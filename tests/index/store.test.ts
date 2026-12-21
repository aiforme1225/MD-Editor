import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbIndexStore } from '../../src/index/store';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('附件與筆記快取（blobs）', () => {
  it('連續寫入：都讀得到；只有第一次會讀出所有記錄來算總大小（第 4 批審查）', async () => {
    const store = new IndexedDbIndexStore();
    const getAll = vi.spyOn(IDBIndex.prototype, 'getAll');
    for (let i = 0; i < 5; i++) await store.putBlob(`note:${i}`, `md5-${i}`, new Blob([`內容 ${i}`]));
    for (let i = 0; i < 5; i++) expect(await store.getLatestBlob(`note:${i}`)).toMatchObject({ md5: `md5-${i}` });
    expect(getAll).toHaveBeenCalledTimes(1);
    getAll.mockRestore();
    await store.shutdown();
  });
});
