/**
 * 選擇視窗的資料來源（F-OPEN-10、F-OPEN-6、F-VAULT-4）：只列出資料夾與 .md、標出 vault、全部是讀取請求。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DriveClient, type FileMeta, FOLDER_MIME } from '../../src/drive/client';
import { createDriveBrowser, sortEntries, toEntries } from '../../src/drive/picker';

const folder = (id: string, name: string, parent: string): FileMeta => ({ id, name, mimeType: FOLDER_MIME, parents: [parent] });
const file = (id: string, name: string, parent: string, mimeType = 'text/markdown'): FileMeta => ({ id, name, mimeType, parents: [parent] });

const items: (FileMeta & { shared?: boolean })[] = [
  { id: 'root', name: '我的雲端硬碟', mimeType: FOLDER_MIME },
  folder('vault', '筆記', 'root'),
  folder('obs', '.obsidian', 'vault'),
  folder('plain', '一般資料夾', 'root'),
  folder('sub', '子資料夾', 'vault'),
  file('n1', '會議.md', 'sub'),
  file('pdf', '報告.pdf', 'root', 'application/pdf'),
  file('n2', '待辦.md', 'root'),
  file('hidden', '.隱藏.md', 'root'),
  { ...folder('shared', '別人的 vault', 'someone'), shared: true },
  { ...folder('obs2', '.obsidian', 'shared') },
];

/** 攔截 fetch：依 q 參數回應，記下每個請求的方法 */
function interceptDrive() {
  const requests: { method: string; q: string | null }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const q = u.searchParams.get('q');
    requests.push({ method: init.method ?? 'GET', q });
    if (u.pathname.endsWith('/files')) {
      const text = q ?? '';
      let found = items.filter((item) => !/trashed = true/.test(text));
      if (/sharedWithMe = true/.test(text)) found = found.filter((item) => item.shared);
      const parents = [...text.matchAll(/'([^']+)' in parents/g)].map((match) => match[1]);
      if (parents.length > 0) found = found.filter((item) => item.parents?.some((parent) => parents.includes(parent)));
      const name = /name = '([^']+)'/.exec(text)?.[1];
      if (name) found = found.filter((item) => item.name === name);
      const contains = /name contains '([^']+)'/.exec(text)?.[1];
      if (contains) found = found.filter((item) => item.name.includes(contains));
      if (/mimeType != /.test(text)) found = found.filter((item) => item.mimeType !== FOLDER_MIME);
      return new Response(JSON.stringify({ files: found }));
    }
    const id = decodeURIComponent(u.pathname.split('/').pop() ?? '');
    const item = items.find((entry) => entry.id === id);
    return item ? new Response(JSON.stringify(item)) : new Response('{}', { status: 404 });
  });
  return { browser: createDriveBrowser(new DriveClient(() => 'token')), requests };
}

afterEach(() => vi.unstubAllGlobals());

describe('選擇視窗的清單', () => {
  it('只留下資料夾與 .md 筆記，隱藏的（. 開頭）不列出', () => {
    const entries = toEntries(items.filter((item) => item.parents?.[0] === 'root' || item.parents?.[0] === 'vault'));
    expect(entries.map((entry) => entry.name).sort()).toEqual(['一般資料夾', '子資料夾', '待辦.md', '筆記'].sort());
  });

  it('資料夾排在筆記前面', () => {
    const sorted = sortEntries(toEntries([file('a', 'A.md', 'root'), folder('b', 'B', 'root')]));
    expect(sorted.map((entry) => entry.kind)).toEqual(['folder', 'note']);
  });

  it('列出資料夾時標出有 .obsidian 的 vault（一次查詢多個資料夾）', async () => {
    const { browser } = interceptDrive();
    const entries = await browser.listFolder('root');
    expect(entries.map((entry) => [entry.name, entry.isVault])).toEqual([
      ['一般資料夾', false],
      ['筆記', true],
      ['待辦.md', false],
    ]);
  });

  it('與我共用：也會標出 vault', async () => {
    const { browser } = interceptDrive();
    expect(await browser.listShared()).toMatchObject([{ id: 'shared', isVault: true }]);
  });

  it('用檔名搜尋：只回傳 .md 筆記', async () => {
    const { browser } = interceptDrive();
    expect((await browser.searchNotes('會議')).map((entry) => entry.id)).toEqual(['n1']);
    expect(await browser.searchNotes('  ')).toEqual([]);
  });

  it('用名稱搜尋資料夾（選 vault 用）：只回傳資料夾，vault 排前面', async () => {
    const { browser } = interceptDrive();
    const found = await browser.searchFolders('資料夾');
    expect(found.every((entry) => entry.kind === 'folder')).toBe(true);
    expect(found.map((entry) => entry.id)).toEqual(['plain', 'sub']);
    expect((await browser.searchFolders('筆記'))[0]).toMatchObject({ id: 'vault', isVault: true });
    expect(await browser.searchFolders(' ')).toEqual([]);
  });

  it('從最上層到資料夾的路徑（手動指定 vault 時的起點）', async () => {
    const { browser } = interceptDrive();
    expect(await browser.ancestors('sub')).toEqual([
      { id: 'root', name: '我的雲端硬碟' },
      { id: 'vault', name: '筆記' },
      { id: 'sub', name: '子資料夾' },
    ]);
  });

  it('檢查資料夾是不是筆記的上層資料夾', async () => {
    const { browser } = interceptDrive();
    const note = file('n1', '會議.md', 'sub');
    expect(await browser.contains('vault', note)).toBe(true);
    expect(await browser.contains('sub', note)).toBe(true);
    expect(await browser.contains('plain', note)).toBe(false);
  });

  it('往上查到沒有權限的資料夾：回答「不在裡面」，不丟出錯誤', async () => {
    const { browser } = interceptDrive();
    // 上層 nowhere 不存在（Drive 回 404）
    expect(await browser.contains('vault', file('n9', '別人的.md', 'nowhere'))).toBe(false);
  });

  it('S-5：瀏覽、搜尋、檢查 vault 全部只有讀取請求', async () => {
    const { browser, requests } = interceptDrive();
    await browser.listFolder('root');
    await browser.listShared();
    await browser.searchNotes('會議');
    await browser.searchFolders('筆記');
    await browser.ancestors('sub');
    await browser.hasObsidian('plain');
    await browser.contains('vault', file('n1', '會議.md', 'sub'));
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
    // 查詢 vault 標記時只查名為 .obsidian 的資料夾，不列出 .obsidian 裡面的檔案（S-24）
    expect(requests.some((request) => request.q?.includes("'obs' in parents"))).toBe(false);
  });
});
