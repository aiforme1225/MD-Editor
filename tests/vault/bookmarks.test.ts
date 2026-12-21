/**
 * 書籤（F-PLUG-6）：解析 Obsidian 的 bookmarks.json、顯示名稱、只讀（S-1）、檔案沒變就不重新下載。
 */
import { describe, expect, it } from 'vitest';
import type { FileMeta } from '../../src/drive/client';
import { bookmarkLabel, EMPTY_BOOKMARKS, loadBookmarks, parseBookmarks, parseSubpath } from '../../src/vault/bookmarks';

// Obsidian 1.x 實際的格式（含群組、各種類型、舊版的 heading）
const SAMPLE = JSON.stringify({
  items: [
    { type: 'file', ctime: 1, path: '專案/會議.md' },
    { type: 'file', ctime: 2, path: '專案/會議.md', subpath: '#決議', title: '會議的決議' },
    { type: 'file', ctime: 3, path: '讀書.md', subpath: '#^key-point' },
    { type: 'folder', ctime: 4, path: '專案' },
    {
      type: 'group',
      ctime: 5,
      title: '常用',
      items: [
        { type: 'search', ctime: 6, query: 'tag:#待辦' },
        { type: 'url', ctime: 7, url: 'https://obsidian.md', title: 'Obsidian 官網' },
      ],
    },
    { type: 'graph', ctime: 8, title: '關係圖' },
    { type: 'heading', ctime: 9, path: '舊.md', subpath: '#第一章#第一節' },
    { type: 'url', ctime: 10, url: 'javascript:alert(1)' },
    { type: 'file', ctime: 11 },
  ],
});

describe('解析 bookmarks.json', () => {
  it('各種類型都轉成書籤；壞掉的項目與不安全的網址略過', () => {
    const items = parseBookmarks(SAMPLE);
    expect(items.map((item) => item.kind)).toEqual(['file', 'file', 'file', 'folder', 'group', 'other', 'file']);
    expect(items[1]).toMatchObject({ kind: 'file', path: '專案/會議.md', heading: '決議', block: null, title: '會議的決議' });
    expect(items[2]).toMatchObject({ heading: null, block: 'key-point' });
    expect(items[4]).toMatchObject({ kind: 'group', title: '常用' });
    expect(items[4]?.kind === 'group' && items[4].items.map((item) => item.kind)).toEqual(['search', 'url']);
  });

  it('不是 JSON、沒有 items、沒有檔案時都是空清單', () => {
    expect(parseBookmarks('{壞掉')).toEqual([]);
    expect(parseBookmarks('{}')).toEqual([]);
    expect(parseBookmarks(null)).toEqual([]);
  });

  it('subpath：#標題、#^區塊、巢狀標題取最後一層', () => {
    expect(parseSubpath('#決議')).toEqual({ heading: '決議', block: null });
    expect(parseSubpath('#^abc')).toEqual({ heading: null, block: 'abc' });
    expect(parseSubpath('#第一章#第一節')).toEqual({ heading: '第一節', block: null });
    expect(parseSubpath(undefined)).toEqual({ heading: null, block: null });
  });

  it('顯示名稱：自訂標題優先，否則用檔名（去掉 .md）加上標題', () => {
    const [plain, titled, block, folder] = parseBookmarks(SAMPLE);
    expect(bookmarkLabel(plain!)).toBe('會議');
    expect(bookmarkLabel(titled!)).toBe('會議的決議');
    expect(bookmarkLabel(block!)).toBe('讀書 › ^key-point');
    expect(bookmarkLabel(folder!)).toBe('專案');
  });
});

describe('讀取書籤（只讀 .obsidian/bookmarks.json）', () => {
  function fakeDrive(bookmarks: { md5: string; json: string } | null) {
    const calls: string[] = [];
    const drive = {
      async listChildren(folderId: string, options: { name?: string; foldersOnly?: boolean } = {}): Promise<FileMeta[]> {
        calls.push(`list ${folderId} ${options.name ?? ''}`);
        if (folderId === 'vault') return [{ id: 'obs', name: '.obsidian', mimeType: 'application/vnd.google-apps.folder' }];
        if (folderId === 'obs' && bookmarks && options.name === 'bookmarks.json')
          return [{ id: 'bm', name: 'bookmarks.json', mimeType: 'application/json', md5Checksum: bookmarks.md5 }];
        return [];
      },
      async download(id: string): Promise<Uint8Array> {
        calls.push(`download ${id}`);
        return new TextEncoder().encode(bookmarks?.json ?? '');
      },
    };
    return { drive, calls };
  }

  it('讀到書籤；只用到列出與下載（S-1：不寫入 .obsidian）', async () => {
    const { drive, calls } = fakeDrive({ md5: 'a', json: SAMPLE });
    const result = await loadBookmarks(drive, 'vault');
    expect(result.md5).toBe('a');
    expect(result.items).toHaveLength(7);
    expect(calls.every((call) => call.startsWith('list') || call.startsWith('download'))).toBe(true);
  });

  it('檔案沒變（內容雜湊一樣）就不重新下載', async () => {
    const { drive, calls } = fakeDrive({ md5: 'a', json: SAMPLE });
    const first = await loadBookmarks(drive, 'vault');
    calls.length = 0;
    expect(await loadBookmarks(drive, 'vault', first)).toBe(first);
    expect(calls.some((call) => call.startsWith('download'))).toBe(false);
  });

  it('沒有書籤檔（沒用書籤外掛）時是空清單', async () => {
    expect(await loadBookmarks(fakeDrive(null).drive, 'vault')).toEqual(EMPTY_BOOKMARKS);
  });
});
