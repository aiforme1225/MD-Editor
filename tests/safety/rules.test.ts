/**
 * Vault 資料安全鐵則（規格書 3.5，S-1～S-24）：每一條至少一個測試（規格書 11.2）。
 * 多數規則的細部測試在各模組的測試檔；這裡逐條列出，並用「攔截所有 Drive API 呼叫」的方式驗證唯讀操作。
 * 還沒實作的功能（附件、操作記錄、appDataFolder）以 todo 標示，實作時要補上。
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DriveClient, FOLDER_MIME } from '../../src/drive/client';
import { createDriveBrowser } from '../../src/drive/picker';
import { Autosave } from '../../src/sync/autosave';
import { checkBeforeSave } from '../../src/sync/save-guard';
import { checkFileName, findDuplicate } from '../../src/vault/filename';
import { decodeNote, encodeNote } from '../../src/vault/text-codec';
import { parseInThread } from '../../src/index/parser-client';
import { IndexedDbIndexStore } from '../../src/index/store';
import { VaultIndex } from '../../src/index/vault-index';
import { IndexedDbOpLog, MemoryOpLog, OPLOG_KEEP_DAYS, sizeChange } from '../../src/sync/oplog';
import {
  attachmentFolder,
  DEFAULT_SETTINGS,
  findVault,
  isProtectedPath,
  listVault,
  loadSettings,
  planNewNote,
  safeAttachmentName,
  uniqueAttachmentName,
} from '../../src/vault/vault';

const SRC = join(import.meta.dirname, '../../src');
function listSource(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSource(full);
    return /\.(ts|js|svelte)$/.test(entry.name) ? [full] : [];
  });
}
// 路徑一律用 / 分隔（Windows 的 relative() 會回傳 \），比對結果才不受作業系統影響
const sources = listSource(SRC).map((file) => ({
  file: relative(SRC, file).split(sep).join('/'),
  text: readFileSync(file, 'utf8'),
}));
const filesUsing = (pattern: RegExp) => sources.filter((source) => pattern.test(source.text)).map((source) => source.file);

/** 模擬的 Drive：資料夾樹＋記錄每一個請求的方法與網址 */
function interceptDrive() {
  const items = [
    { id: 'root', name: '我的雲端硬碟', mimeType: FOLDER_MIME, parents: [] as string[] },
    { id: 'vault', name: '筆記', mimeType: FOLDER_MIME, parents: ['root'] },
    { id: 'obs', name: '.obsidian', mimeType: FOLDER_MIME, parents: ['vault'] },
    { id: 'appjson', name: 'app.json', mimeType: 'application/json', parents: ['obs'], content: '{}' },
    { id: 'sub', name: '資料夾', mimeType: FOLDER_MIME, parents: ['vault'] },
    { id: 'n1', name: '筆記.md', mimeType: 'text/markdown', parents: ['sub'], content: '# 標題\n' },
    { id: 'outside', name: '其他.md', mimeType: 'text/markdown', parents: ['root'], content: '' },
  ];
  const requests: { method: string; url: string }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    requests.push({ method: init.method ?? 'GET', url });
    const u = new URL(url);
    // 變更記錄（vault 索引的增量更新）
    if (u.pathname.endsWith('/changes/startPageToken')) return new Response(JSON.stringify({ startPageToken: '1' }));
    if (u.pathname.endsWith('/changes')) {
      const file = items.find((i) => i.id === 'n1');
      return new Response(JSON.stringify({ changes: [{ fileId: 'n1', file: { ...file, md5Checksum: 'changed' } }], newStartPageToken: '2' }));
    }
    if (u.pathname.endsWith('/files')) {
      const q = u.searchParams.get('q') ?? '';
      const parent = /'([^']+)' in parents/.exec(q)?.[1];
      const name = /name = '([^']+)'/.exec(q)?.[1];
      const files = items.filter((i) => i.parents.includes(parent ?? '') && (!name || i.name === name));
      return new Response(JSON.stringify({ files }));
    }
    const id = decodeURIComponent(u.pathname.split('/').pop() ?? '');
    const item = items.find((i) => i.id === id);
    if (u.searchParams.get('alt') === 'media') return new Response(new TextEncoder().encode(item?.content ?? ''));
    return new Response(JSON.stringify(item));
  });
  return { drive: new DriveClient(() => 'token'), requests };
}

afterEach(() => vi.unstubAllGlobals());

describe('A. 不在 Vault 裡留下任何多餘的東西', () => {
  it('S-1：.obsidian 裡的檔案只能唯讀；不能在 .obsidian 裡建立筆記', () => {
    expect(isProtectedPath('.obsidian/plugins/x/README.md')).toBe(true);
    expect(isProtectedPath('資料夾/筆記.md')).toBe(false);
    const listing = { files: [], folders: new Map([['', 'vault'], ['.obsidian', 'obs']]) };
    expect(planNewNote('.obsidian/新筆記', '筆記.md', DEFAULT_SETTINGS, listing).ok).toBe(false);
  });

  it('S-1：讀取 Obsidian 設定時只有讀取請求', async () => {
    const { drive, requests } = interceptDrive();
    await loadSettings(drive, 'vault');
    expect(requests.every((r) => r.method === 'GET')).toBe(true);
  });

  it('S-2：App 的設定、草稿、索引、附件快取只存在瀏覽器；新建的檔案只有使用者要求的筆記、資料夾與貼上的附件', () => {
    expect(readFileSync(join(SRC, 'sync/drafts.ts'), 'utf8')).not.toMatch(/drive\/client/);
    expect(readFileSync(join(SRC, 'ui/prefs.ts'), 'utf8')).not.toMatch(/drive\/client/);
    const listing = { files: [], folders: new Map([['', 'vault']]) };
    const plan = planNewNote('想法', '筆記.md', DEFAULT_SETTINGS, listing);
    expect(plan.ok && plan.name).toBe('想法.md');
  });

  it.todo('S-3：跨電腦同步偏好設定只用 appDataFolder（P2，尚未實作）');

  it('S-4：建立檔案時只送檔名、資料夾與類型，程式中沒有自訂屬性', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body as Uint8Array));
      return new Response('{"id":"x"}');
    });
    await new DriveClient(() => 't').createFile('a.md', 'p', new Uint8Array(), 'text/markdown');
    await new DriveClient(() => 't').createFolder('新資料夾', 'p');
    // 建立資料夾（檔案樹「新增資料夾」）也只送名稱、上層資料夾與類型
    expect(JSON.parse(bodies[1] ?? '{}')).toEqual({ name: '新資料夾', parents: ['p'], mimeType: FOLDER_MIME });
    // 只有使用者在檔案樹按「新增資料夾」時才建立（呼叫的地方只有編輯器主畫面）
    expect(filesUsing(/createFolder\(/).sort()).toEqual(['drive/client.ts', 'ui/NoteEditor.svelte']);
    const json = bodies[0]?.slice(bodies[0].indexOf('{'), bodies[0].indexOf('}') + 1) ?? '';
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(['mimeType', 'name', 'parents']);
    expect(filesUsing(/appProperties|['"`]properties['"`]\s*:/)).toEqual([]);
  });
});

describe('B. 只改使用者明確要改的內容', () => {
  it('S-5：開啟、判定 vault、列出檔案都只有讀取請求（攔截所有 Drive API 呼叫）', async () => {
    const { drive, requests } = interceptDrive();
    const file = await drive.getMetadata('n1');
    await drive.download('n1');
    await findVault(drive, file);
    await listVault(drive, 'vault');
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.filter((r) => r.method !== 'GET')).toEqual([]);
  });

  it('S-5：首頁的選擇視窗（瀏覽、搜尋、標出 vault、手動指定 vault 的檢查）都只有讀取請求（F-OPEN-10）', async () => {
    const { drive, requests } = interceptDrive();
    const browser = createDriveBrowser(drive);
    await browser.listFolder('root');
    await browser.listShared();
    await browser.searchNotes('筆記');
    await browser.ancestors('sub');
    await browser.hasObsidian('sub');
    await browser.contains('vault', await drive.getMetadata('n1'));
    // 手動指定的 vault 也只是往上找，不在 Drive 建立 .obsidian（F-VAULT-4）
    expect((await findVault(drive, await drive.getMetadata('outside'), new Set(['root'])))?.id).toBe('root');
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.filter((r) => r.method !== 'GET')).toEqual([]);
    // 選擇視窗與首頁不呼叫任何寫入
    expect(filesUsing(/\b(createFile|createFolder|updateContent)\(/).filter((file) => /picker|Home|DrivePicker/.test(file))).toEqual([]);
  });

  it('S-5：建立 vault 索引、用變更記錄增量更新，都只有讀取請求（攔截所有 Drive API 呼叫）', async () => {
    const { drive, requests } = interceptDrive();
    const index: VaultIndex = new VaultIndex({
      drive,
      store: new IndexedDbIndexStore(),
      parse: parseInThread,
      vaultId: 'vault',
      onChange: () => undefined,
      watch: () => ({ start: () => undefined, stop: () => undefined, checkNow: () => index.refresh() }),
    });
    await index.open();
    await index.checkNow();
    index.stop();
    expect(requests.some((r) => r.url.includes('/changes'))).toBe(true);
    expect(requests.some((r) => new URL(r.url).searchParams.get('alt') === 'media')).toBe(true);
    expect(requests.filter((r) => r.method !== 'GET')).toEqual([]);
    // 不會碰到 .obsidian 裡的檔案（只查詢 vault 底下的資料夾）
    expect(requests.some((r) => r.url.includes('appjson'))).toBe(false);
  });

  it('S-5、S-6：沒有編輯就不存檔，也不會自動加入任何內容', async () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const autosave = new Autosave('原文', { save, onStatus: () => undefined });
    autosave.edit('原文');
    await vi.advanceTimersByTimeAsync(60000);
    expect(save).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('S-7：App 不解析也不重新產生 YAML（沒有 YAML 函式庫）', () => {
    expect(filesUsing(/from ['"](js-)?yaml['"]/)).toEqual([]);
  });

  it('S-8：沒有一次修改多個檔案的操作（重新命名、移動）', () => {
    expect(filesUsing(/\b(addParents|removeParents)\b/)).toEqual([]);
    expect(filesUsing(/updateContent\(/).sort()).toEqual(['drive/client.ts', 'ui/NoteEditor.svelte']);
  });

  it('S-9：不認得的語法（Dataview、Templater、HTML 註解）原文保留', () => {
    const text = '```dataview\nLIST\n```\n<% tp.date.now() %>\n<!-- 註解 -->\n欄位:: 值\n';
    const format = { bom: false, lineEnding: '\n' as const };
    const decoded = decodeNote(encodeNote(text, format));
    expect(decoded.editable && decoded.text).toBe(text);
  });
});

describe('C. 寫入方式不影響 Obsidian 與同步工具', () => {
  it('S-10：更新一律原地 PATCH（只在 drive/client.ts），沒有刪除後重建', () => {
    expect(filesUsing(/['"`]PATCH['"`]/)).toEqual(['drive/client.ts']);
    expect(filesUsing(/method\s*:\s*['"`]DELETE['"`]/)).toEqual([]);
  });

  it('S-11：BOM、CRLF、檔尾換行、行尾空白都位元組保真', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('a  \r\nb\r\n')]);
    const decoded = decodeNote(bytes);
    if (!decoded.editable) throw new Error('應該可以編輯');
    expect([...encodeNote(decoded.text, decoded.format)]).toEqual([...bytes]);
  });

  it('S-12：檔案還沒完整載入時不允許存檔', () => {
    const guard = checkBeforeSave({ loaded: false, editable: true, baseText: '', text: 'x', baseMd5: 'a', remoteMd5: 'a' });
    expect(guard).toEqual({ action: 'block', reason: 'not-loaded' });
  });

  it('S-13：不是有效 UTF-8 或二進位檔只能唯讀', () => {
    expect(decodeNote(new Uint8Array([0xff, 0xfe, 0x41])).editable).toBe(false);
    expect(decodeNote(new Uint8Array([0x41, 0x00, 0x42])).editable).toBe(false);
  });

  it('S-14：要存成空白或刪減超過 80% 時先要求確認', () => {
    const guard = checkBeforeSave({ loaded: true, editable: true, baseText: '原本的內容', text: '', baseMd5: 'a', remoteMd5: 'a' });
    expect(guard.action).toBe('confirm');
  });

  it('S-15：Drive 上有更新的版本時不寫入', () => {
    const guard = checkBeforeSave({ loaded: true, editable: true, baseText: '原文', text: '新', baseMd5: 'a', remoteMd5: 'b' });
    expect(guard).toEqual({ action: 'block', reason: 'remote-changed' });
  });

  it('S-16：程式中沒有任何刪除或移到垃圾桶的 Drive API', () => {
    expect(filesUsing(/files\.delete\b|emptyTrash|['"`]?trashed['"`]?\s*:/)).toEqual([]);
  });
});

describe('D. 建立檔案時，名稱要讓所有裝置都能用', () => {
  it('S-17：禁止的字元、開頭結尾、保留名稱', () => {
    for (const name of ['a:b.md', 'a#b.md', '.hidden.md', 'a.', 'CON.md']) expect(checkFileName(name)).not.toBeNull();
  });

  it('S-18：同一個資料夾內不能同名', () => {
    expect(findDuplicate('筆記.md', ['筆記.md'])).toBe('筆記.md');
  });

  it('S-19：只差大小寫也不行', () => {
    expect(findDuplicate('note.md', ['Note.md'])).toBe('Note.md');
  });

  it('S-20：比對時 NFC／NFD 視為相同', () => {
    expect(findDuplicate('é.md', ['é.md'.normalize('NFD')])).not.toBeNull();
  });

  it('S-21：貼上圖片時檔名已存在就加「 1」「 2」（只差大小寫、NFD 也算重名）', () => {
    expect(uniqueAttachmentName('Pasted image 1.png', [])).toBe('Pasted image 1.png');
    expect(uniqueAttachmentName('圖.png', ['圖.png'])).toBe('圖 1.png');
    expect(uniqueAttachmentName('圖.png', ['圖.PNG', '圖 1.png'])).toBe('圖 2.png');
    expect(uniqueAttachmentName('é.png', ['é.png'.normalize('NFD')])).toBe('é 1.png');
  });

  it('S-17、S-1：拖曳進來的檔名去掉不允許的字元；附件不會放進隱藏資料夾或 vault 外面', () => {
    expect(safeAttachmentName('a:b*c?.png')).toBe('a-b-c-.png');
    expect(safeAttachmentName('.隱藏.png')).toBe('隱藏.png');
    expect(checkFileName(safeAttachmentName('[[x]]#^.pdf'))).toBeNull();
    expect(attachmentFolder('.obsidian', '筆記.md')).toBeNull();
    expect(attachmentFolder('../外面', '筆記.md')).toBeNull();
    expect(attachmentFolder('./附件', '資料夾/筆記.md')).toBe('資料夾/附件');
  });
});

describe('E. 透明與可追溯', () => {
  it('S-22：每一個寫入 Drive 的地方都記下操作記錄（修改、建立筆記、上傳、建立資料夾）', () => {
    const editor = readFileSync(join(SRC, 'ui/NoteEditor.svelte'), 'utf8');
    const writes = editor.match(/drive\.(updateContent|createFile|createFolder)\(/g) ?? [];
    // logWrite 的呼叫次數（扣掉函式本身的定義）要和寫入的次數一樣
    const logs = (editor.match(/logWrite\(/g) ?? []).length - 1;
    expect(writes.length).toBeGreaterThan(0);
    expect(logs).toBe(writes.length);
    // 寫入只出現在編輯器主畫面（其他地方沒有可以漏記的寫入）
    expect(filesUsing(/\.(updateContent|createFile|createFolder)\(/)).toEqual(['ui/NoteEditor.svelte']);
  });

  it('S-22：操作記錄存在這台電腦、新的在前面、保留 90 天', async () => {
    const log = new IndexedDbOpLog();
    const base = { vaultId: 'v', path: '筆記.md', action: 'update' as const, version: '2' };
    await log.record({ ...base, at: Date.now() - (OPLOG_KEEP_DAYS + 1) * 24 * 60 * 60 * 1000, fileId: 'old', before: 1, after: 2 });
    await log.record({ ...base, at: Date.now() - 1000, fileId: 'a', before: 10, after: 25 });
    await log.record({ ...base, at: Date.now(), fileId: 'b', before: null, after: 2048 });
    const list = await log.list();
    expect(list.map((entry) => entry.fileId)).toEqual(['b', 'a']);
    expect(sizeChange(list[1] as never)).toBe('+15 位元組');
    expect(sizeChange(list[0] as never)).toBe('2.0 KB');
    await log.shutdown();
  });

  it('S-22＋N-SEC-8：公用電腦模式的操作記錄只放在記憶體，新的在前面，登出時清空（第 5 批審查）', async () => {
    const log = new MemoryOpLog();
    const base = { vaultId: 'v', path: '筆記.md', action: 'update' as const, version: '2', before: 1, after: 2 };
    await log.record({ ...base, at: 1, fileId: 'a' });
    await log.record({ ...base, at: 2, fileId: 'b' });
    expect((await log.list()).map((entry) => entry.fileId)).toEqual(['b', 'a']);
    await log.shutdown();
    await log.record({ ...base, at: 3, fileId: 'c' });
    await expect(log.list()).rejects.toThrow();
  });

  it('S-23：背景程式（偵測遠端變更、草稿、分頁協調、vault 索引）不會寫入 Drive', () => {
    for (const file of [
      'sync/remote-watch.ts',
      'sync/drafts.ts',
      'sync/tab-coordinator.ts',
      'index/vault-index.ts',
      'index/store.ts',
      'index/parse.ts',
      'index/parse.worker.ts',
      'index/parser-client.ts',
    ]) {
      expect(readFileSync(join(SRC, file), 'utf8')).not.toMatch(/updateContent|createFile|createFolder/);
    }
    expect(filesUsing(/createFile\(/).sort()).toEqual(['drive/client.ts', 'ui/NoteEditor.svelte']);
  });

  it('S-24：只列出 vault 之下；往上找 vault 時只查詢名為 .obsidian 的資料夾', async () => {
    const { drive, requests } = interceptDrive();
    await findVault(drive, await drive.getMetadata('outside'));
    const lists = requests.filter((r) => r.url.includes('/files?')).map((r) => new URL(r.url).searchParams.get('q'));
    expect(lists.every((q) => q?.includes("name = '.obsidian'"))).toBe(true);
    requests.length = 0;
    await listVault(drive, 'vault');
    const parents = requests.map((r) => /'([^']+)' in parents/.exec(new URL(r.url).searchParams.get('q') ?? '')?.[1]);
    expect(parents.sort()).toEqual(['sub', 'vault']);
  });
});
