import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DriveChange, DriveError, type FileMeta, FOLDER_MIME } from '../../src/drive/client';
import { parseInThread } from '../../src/index/parser-client';
import { IndexedDbIndexStore, MemoryIndexStore } from '../../src/index/store';
import { type IndexProgress, VaultIndex, type VaultIndexState } from '../../src/index/vault-index';

type Item = FileMeta & { content?: string; trashed?: boolean };

/** 模擬的 Drive：資料夾樹、檔案內容、變更記錄；記錄列出與下載了哪些檔案 */
class FakeDrive {
  items = new Map<string, Item>();
  downloads: string[] = [];
  listCalls = 0;
  pendingChanges: DriveChange[] = [];
  private token = 1;
  /** 下一次 listChanges 丟出的錯誤（模擬起點失效） */
  failNextChanges: Error | null = null;

  constructor(items: Item[]) {
    for (const item of items) this.add(item);
  }

  add(item: Item): Item {
    const full = { ...item, ...(item.content !== undefined ? { md5Checksum: `md5:${item.content}` } : {}) };
    this.items.set(item.id, full);
    return full;
  }

  /** 別的裝置修改、新增、移動或刪除了檔案：更新 Drive 並記一筆變更 */
  change(item: Item, removed = false): void {
    const full = this.add(item);
    this.pendingChanges.push(removed ? { fileId: item.id, removed: true } : { fileId: item.id, file: full });
  }

  async listChildren(folderId: string): Promise<FileMeta[]> {
    this.listCalls++;
    return [...this.items.values()].filter((item) => !item.trashed && (item.parents ?? []).includes(folderId));
  }

  async download(fileId: string): Promise<Uint8Array> {
    this.downloads.push(fileId);
    return new TextEncoder().encode(this.items.get(fileId)?.content ?? '');
  }

  async getStartPageToken(): Promise<string> {
    return String(this.token);
  }

  async listChanges(_pageToken: string): Promise<{ changes: DriveChange[]; nextToken: string }> {
    if (this.failNextChanges) {
      const error = this.failNextChanges;
      this.failNextChanges = null;
      throw error;
    }
    const changes = this.pendingChanges.splice(0);
    return { changes, nextToken: String(++this.token) };
  }
}

const folder = (id: string, name: string, parent: string): Item => ({ id, name, mimeType: FOLDER_MIME, parents: [parent] });
const note = (id: string, name: string, parent: string, content: string): Item => ({ id, name, mimeType: 'text/markdown', parents: [parent], content });

function sampleDrive() {
  return new FakeDrive([
    folder('vault', '筆記', 'root'),
    folder('obs', '.obsidian', 'vault'),
    note('plugin', '說明.md', 'obs', '[[不該被索引]]'),
    folder('sub', '專案', 'vault'),
    note('a', '首頁.md', 'vault', '[[會議]] #首頁'),
    note('b', '會議.md', 'sub', '---\naliases: [十月會議]\n---\n# 會議\n'),
    { id: 'img', name: '圖.png', mimeType: 'image/png', parents: ['sub'], md5Checksum: 'img' },
    note('outside', '外面.md', 'root', '不在 vault 裡'),
  ]);
}

// 每個測試用全新的 IndexedDB，互不影響
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

function createIndex(drive: FakeDrive, options: { store?: IndexedDbIndexStore; vaultId?: string; priorityId?: string } = {}) {
  const states: VaultIndexState[] = [];
  const progress: (IndexProgress | null)[] = [];
  const store = options.store ?? new IndexedDbIndexStore();
  const index: VaultIndex = new VaultIndex({
    drive,
    store,
    parse: parseInThread,
    vaultId: options.vaultId ?? 'vault',
    priorityId: options.priorityId ?? null,
    onChange: (state) => states.push(state),
    onProgress: (value) => progress.push(value),
    watch: () => ({ start: () => undefined, stop: () => undefined, checkNow: () => index.refresh() }),
  });
  return { index, states, progress, store };
}

/** 等背景的下載解析做完 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
// 排序方式依執行環境的語系而不同，比對時一律用預設排序
const paths = (state: VaultIndexState) => state.files.map((file) => file.path).sort();

describe('vault 索引：第一次完整掃描', () => {
  it('列出 vault 裡的檔案（略過 .obsidian 與 vault 外面），下載並解析每一篇筆記', async () => {
    const drive = sampleDrive();
    const { index } = createIndex(drive);
    await index.open();
    await settle();
    expect(paths(index.state)).toEqual(['專案/圖.png', '專案/會議.md', '首頁.md'].sort());
    expect(index.state.folders.get('專案')).toBe('sub');
    expect(drive.downloads.sort()).toEqual(['a', 'b']);
    expect(index.state.metas.get('a')?.meta.links[0]?.path).toBe('會議');
    expect(index.state.metas.get('b')?.meta.aliases).toEqual(['十月會議']);
  });

  it('正在開的那篇最先下載；進度從 0 數到總數，完成時是 null', async () => {
    const drive = sampleDrive();
    const { index, progress } = createIndex(drive, { priorityId: 'b' });
    await index.open();
    await settle();
    expect(drive.downloads[0]).toBe('b');
    expect(progress[0]).toEqual({ done: 0, total: 2 });
    expect(progress.at(-1)).toBeNull();
    expect(progress).toContainEqual({ done: 2, total: 2 });
  });
});

describe('vault 索引：再開啟時先用本機資料，再增量更新', () => {
  async function indexedOnce() {
    const drive = sampleDrive();
    const store = new IndexedDbIndexStore();
    const vaultId = 'vault';
    const first = createIndex(drive, { store, vaultId });
    await first.index.open();
    await settle();
    first.index.stop();
    drive.downloads = [];
    drive.listCalls = 0;
    return { drive, store, vaultId };
  }

  it('從 IndexedDB 讀回檔案清單與解析結果，不重新列出、不重新下載', async () => {
    const { drive, store, vaultId } = await indexedOnce();
    const { index, states } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    expect(paths(states[0] as VaultIndexState)).toEqual(['專案/圖.png', '專案/會議.md', '首頁.md'].sort());
    expect(states[0]?.metas.get('b')?.meta.aliases).toEqual(['十月會議']);
    expect(drive.listCalls).toBe(0);
    expect(drive.downloads).toEqual([]);
  });

  it('別的裝置改了、新增、刪除筆記：只下載有變的，刪除的從索引移除', async () => {
    const { drive, store, vaultId } = await indexedOnce();
    const { index } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    drive.change(note('a', '首頁.md', 'vault', '改過了 [[新筆記]]'));
    drive.change(note('c', '新筆記.md', 'sub', '# 新'));
    drive.change(note('b', '會議.md', 'sub', ''), true);
    await index.checkNow();
    expect(paths(index.state)).toEqual(['專案/圖.png', '專案/新筆記.md', '首頁.md'].sort());
    expect(drive.downloads.sort()).toEqual(['a', 'c']);
    expect(index.state.metas.get('a')?.meta.links[0]?.path).toBe('新筆記');
    expect(index.state.metas.has('b')).toBe(false);
    expect(drive.listCalls).toBe(0);
  });

  it('移到垃圾桶、搬出 vault、vault 外面與 .obsidian 裡的變更：不會出現在索引', async () => {
    const { drive, store, vaultId } = await indexedOnce();
    const { index } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    drive.change({ ...note('a', '首頁.md', 'vault', ''), trashed: true });
    drive.change(note('b', '會議.md', 'root', '搬出去了'));
    drive.change(note('outside', '外面.md', 'root', '改了'));
    drive.change(note('plugin', '說明.md', 'obs', '改了'));
    await index.checkNow();
    expect(paths(index.state)).toEqual(['專案/圖.png'].sort());
    expect(drive.downloads).toEqual([]);
  });

  it('資料夾有變動（改名）：重新列出整個 vault，路徑跟著更新，內容沒變的不重新下載', async () => {
    const { drive, store, vaultId } = await indexedOnce();
    const { index } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    drive.change(folder('sub', '工作', 'vault'));
    await index.checkNow();
    expect(paths(index.state)).toEqual(['工作/圖.png', '工作/會議.md', '首頁.md'].sort());
    expect(drive.listCalls).toBeGreaterThan(0);
    expect(drive.downloads).toEqual([]);
  });

  it('變更記錄的起點失效（Drive 回 4xx）：重新完整掃描', async () => {
    const { drive, store, vaultId } = await indexedOnce();
    const { index } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    drive.failNextChanges = new DriveError('invalid token', 404);
    await index.checkNow();
    expect(drive.listCalls).toBeGreaterThan(0);
  });

  it('被 Drive 限流（403、429）：不重新完整掃描，下次再試（避免送出更多請求）', async () => {
    for (const status of [403, 429]) {
      const { drive, store, vaultId } = await indexedOnce();
      const { index } = createIndex(drive, { store, vaultId });
      await index.open();
      await settle();
      drive.failNextChanges = new DriveError('rate limit exceeded', status);
      await expect(index.checkNow()).rejects.toThrow();
      expect(drive.listCalls).toBe(0);
    }
  });

  it('離線（非 4xx 錯誤）：保留目前的索引，下次再試', async () => {
    const { drive, store, vaultId } = await indexedOnce();
    const { index } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    drive.failNextChanges = new TypeError('Failed to fetch');
    await expect(index.checkNow()).rejects.toThrow();
    expect(paths(index.state)).toEqual(['專案/圖.png', '專案/會議.md', '首頁.md'].sort());
    expect(drive.listCalls).toBe(0);
  });

  it('上次解析到一半就關掉分頁：再開啟時補做還沒解析的筆記', async () => {
    const drive = sampleDrive();
    const store = new IndexedDbIndexStore();
    const vaultId = 'vault';
    // 只存了檔案清單，沒有解析結果
    await store.commit(vaultId, {
      vault: { id: vaultId, pageToken: '1', folders: [['', 'vault'], ['專案', 'sub']], scannedAt: 0 },
      files: [
        { id: 'a', path: '首頁.md', name: '首頁.md', parentId: 'vault', mimeType: 'text/markdown', md5Checksum: 'md5:[[會議]] #首頁' },
      ],
    });
    const { index } = createIndex(drive, { store, vaultId });
    await index.open();
    await settle();
    expect(drive.downloads).toEqual(['a']);
    expect(index.state.metas.get('a')?.meta.tags).toEqual(['首頁']);
  });
});

describe('vault 索引：效能（規格書 N-PERF-5、N-PERF-6）', () => {
  it('500 篇筆記：第一次建立索引在 15 秒內；再開啟時讀回檔案清單在 1 秒內', async () => {
    const items: Item[] = [folder('vault', '筆記', 'root')];
    for (let f = 0; f < 10; f++) items.push(folder(`f${f}`, `資料夾${f}`, 'vault'));
    const body = Array.from({ length: 40 }, (_, i) => `第 ${i} 行，連到 [[筆記${i}]] 和 #標籤${i % 5}，還有一些中文內容。`).join('\n');
    for (let n = 0; n < 500; n++) items.push(note(`n${n}`, `筆記${n}.md`, `f${n % 10}`, `---\naliases: [別名${n}]\n---\n# 筆記${n}\n${body}\n`));
    const drive = new FakeDrive(items);
    const store = new IndexedDbIndexStore();

    let started = performance.now();
    const first = createIndex(drive, { store });
    await first.index.open();
    while (first.index.state.metas.size < 500) await settle();
    const firstTime = performance.now() - started;
    first.index.stop();

    started = performance.now();
    const second = createIndex(drive, { store });
    await second.index.open();
    const reopenTime = performance.now() - started;
    second.index.stop();

    expect(first.index.state.metas.size).toBe(500);
    expect(firstTime).toBeLessThan(15_000);
    expect(second.states[0]?.files.length).toBe(500);
    expect(reopenTime).toBeLessThan(1_000);
  }, 30_000);
});

describe('vault 索引：公用電腦模式只放在記憶體（N-SEC-8）', () => {
  it('同一個分頁裡再開啟時一樣不用重新下載；不會建立 IndexedDB 資料庫', async () => {
    const drive = sampleDrive();
    const store = new MemoryIndexStore();
    const first = createIndex(drive, { store: store as unknown as IndexedDbIndexStore });
    await first.index.open();
    await settle();
    first.index.stop();
    drive.downloads = [];
    const second = createIndex(drive, { store: store as unknown as IndexedDbIndexStore });
    await second.index.open();
    await settle();
    expect(second.states[0]?.metas.get('b')?.meta.aliases).toEqual(['十月會議']);
    expect(drive.downloads).toEqual([]);
    expect((await store.loadContents('vault')).get('a')).toContain('[[會議]]');
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain('md-editor-index');
  });
});

describe('從 vault 清單移除（F-VAULT-4）', () => {
  it('只清除那個 vault 在這台電腦的索引，其他 vault 不受影響', async () => {
    const store = new IndexedDbIndexStore();
    const record = (id: string) => ({ id, pageToken: '1', folders: [['', id]] as [string, string][], scannedAt: 0 });
    const meta = { links: [], headings: [], tags: [], blocks: [], aliases: [] };
    await store.commit('v1', { vault: record('v1'), files: [{ id: 'a', path: 'a.md', name: 'a.md', parentId: 'v1', mimeType: 'text/markdown' }], notes: [{ id: 'a', md5: 'x', text: 'A', meta }] });
    await store.commit('v2', { vault: record('v2'), files: [{ id: 'b', path: 'b.md', name: 'b.md', parentId: 'v2', mimeType: 'text/markdown' }], notes: [{ id: 'b', md5: 'y', text: 'B', meta }] });
    await store.deleteVault('v1');
    expect(await store.load('v1')).toBeNull();
    expect((await store.loadContents('v1')).size).toBe(0);
    expect((await store.load('v2'))?.files.map((file) => file.id)).toEqual(['b']);
    expect((await store.loadContents('v2')).get('b')).toBe('B');
  });
});
