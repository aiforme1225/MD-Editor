import { afterEach, describe, expect, it, vi } from 'vitest';
import { DriveClient, quoteQuery } from '../../src/drive/client';

describe('DriveClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('quoteQuery：跳脫引號與反斜線', () => {
    expect(quoteQuery("it's")).toBe("'it\\'s'");
    expect(quoteQuery('a\\\\b')).toBe("'a\\\\\\\\b'");
  });

  it('listChildren：只查詢這個資料夾、排除垃圾桶，並處理分頁', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      const page = urls.length === 1 ? { files: [{ id: 'a' }], nextPageToken: 't2' } : { files: [{ id: 'b' }] };
      return new Response(JSON.stringify(page));
    });
    const files = await new DriveClient(() => 'token').listChildren('folder1', { name: '.obsidian', foldersOnly: true });
    expect(files.map((f) => f.id)).toEqual(['a', 'b']);
    const q = new URL(urls[0] ?? '').searchParams.get('q');
    expect(q).toBe("'folder1' in parents and trashed = false and name = '.obsidian' and mimeType = 'application/vnd.google-apps.folder'");
    expect(new URL(urls[1] ?? '').searchParams.get('pageToken')).toBe('t2');
  });

  it('createFile：只送檔名、資料夾與類型（不加自訂屬性，S-4），內容原樣上傳', async () => {
    let body = '';
    let method = '';
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      method = init.method ?? '';
      body = new TextDecoder().decode(init.body as Uint8Array);
      return new Response(JSON.stringify({ id: 'new', name: '新筆記.md', mimeType: 'text/markdown' }));
    });
    const meta = await new DriveClient(() => 'token').createFile('新筆記.md', 'folder1', new TextEncoder().encode('第一行\n'), 'text/markdown');
    expect(meta.id).toBe('new');
    expect(method).toBe('POST');
    const json = body.slice(body.indexOf('{'), body.indexOf('}') + 1);
    expect(JSON.parse(json)).toEqual({ name: '新筆記.md', parents: ['folder1'], mimeType: 'text/markdown' });
    expect(body).toContain('\r\n\r\n第一行\n\r\n--');
  });
});
