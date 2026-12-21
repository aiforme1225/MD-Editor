/**
 * 筆記快取（切換筆記加速）：存原始位元組（位元組保真）、記憶體＋持久層兩層、內容雜湊對不上就不用。
 */
import { describe, expect, it } from 'vitest';
import type { FileMeta } from '../../src/drive/client';
import { NoteCache, type NoteCacheBacking, packNote, unpackNote } from '../../src/sync/note-cache';

const meta = (id: string, md5: string, name = `${id}.md`): FileMeta => ({ id, name, mimeType: 'text/markdown', md5Checksum: md5 });
// BOM＋CRLF＋中文：解碼再編碼要一模一樣，所以快取存原始位元組
const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('第一行\r\n第二行\r\n')]);

/** 假的持久層（像 IndexedDB 的 blobs store） */
function fakeBacking() {
  const records = new Map<string, { md5: string; blob: Blob }>();
  const backing: NoteCacheBacking = {
    getLatestBlob: async (id) => records.get(id) ?? null,
    putBlob: async (id, md5, blob) => void records.set(id, { md5, blob }),
  };
  return { backing, records };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('筆記快取', () => {
  it('打包再拆開：中繼資料與原始位元組都一樣（含 BOM、CRLF）', async () => {
    const note = await unpackNote(packNote({ meta: meta('a', 'x', '會議 紀錄.md'), bytes }));
    expect(note?.meta).toEqual(meta('a', 'x', '會議 紀錄.md'));
    expect([...(note?.bytes ?? [])]).toEqual([...bytes]);
  });

  it('壞掉的資料當作沒有', async () => {
    expect(await unpackNote(new Blob([new Uint8Array([0, 0, 0, 99, 1])]))).toBeNull();
    expect(await unpackNote(new Blob([]))).toBeNull();
  });

  it('存入後記憶體馬上讀得到，持久層也有一份（重新整理後用）', async () => {
    const { backing, records } = fakeBacking();
    const cache = new NoteCache(backing);
    cache.put({ meta: meta('a', 'x'), bytes });
    expect((await cache.get('a'))?.meta.md5Checksum).toBe('x');
    await flush();
    expect(records.get('note:a')?.md5).toBe('x');
    // 新的快取（模擬重新整理）：從持久層讀回
    const reloaded = new NoteCache(backing);
    expect([...((await reloaded.get('a'))?.bytes ?? [])]).toEqual([...bytes]);
  });

  it('沒有內容雜湊的檔案不快取；讀不到時回傳 null', async () => {
    const cache = new NoteCache(fakeBacking().backing);
    cache.put({ meta: { id: 'b', name: 'b.md', mimeType: 'text/markdown' }, bytes });
    expect(await cache.get('b')).toBeNull();
    expect(await cache.get('沒有這篇')).toBeNull();
  });

  it('持久層記的雜湊和內容不一致時不用', async () => {
    const { backing, records } = fakeBacking();
    records.set('note:a', { md5: '別的', blob: packNote({ meta: meta('a', 'x'), bytes }) });
    expect(await new NoteCache(backing).get('a')).toBeNull();
  });

  it('記憶體只留最近的幾篇', async () => {
    const cache = new NoteCache(null, 2);
    cache.put({ meta: meta('a', '1'), bytes });
    cache.put({ meta: meta('b', '2'), bytes });
    await cache.get('a');
    cache.put({ meta: meta('c', '3'), bytes });
    expect(await cache.get('b')).toBeNull();
    expect(await cache.get('a')).not.toBeNull();
    expect(await cache.get('c')).not.toBeNull();
  });

  it('持久層出錯不影響使用', async () => {
    const cache = new NoteCache({
      getLatestBlob: async () => {
        throw new Error('壞了');
      },
      putBlob: async () => {
        throw new Error('壞了');
      },
    });
    expect(() => cache.put({ meta: meta('a', 'x'), bytes })).not.toThrow();
    expect(await new NoteCache({ getLatestBlob: async () => Promise.reject(new Error('x')), putBlob: async () => {} }).get('z')).toBeNull();
  });

  it('存回後拿不到雜湊：記憶體裡的舊版本也丟掉，不會先顯示舊內容', async () => {
    const cache = new NoteCache(null);
    cache.put({ meta: meta('f1', 'old'), bytes });
    cache.put({ meta: { id: 'f1', name: 'f1.md', mimeType: 'text/markdown' }, bytes: new Uint8Array([0x41]) });
    expect(await cache.get('f1')).toBeNull();
  });
});
