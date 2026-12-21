import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { signOutAndClear } from '../../src/auth/sign-out';
import { INDEX_DB_NAME, IndexedDbIndexStore } from '../../src/index/store';
import { IndexedDbOpLog, OPLOG_DB_NAME } from '../../src/sync/oplog';
import { DB_NAME, IndexedDbDraftStore } from '../../src/sync/drafts';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

const draft = {
  fileId: 'f1',
  name: '筆記.md',
  userId: null,
  resourceKey: null,
  text: '本機',
  baseText: '原文',
  baseMd5: null,
  updatedAt: 1,
};

async function databaseNames(): Promise<string[]> {
  return (await indexedDB.databases()).map((db) => db.name ?? '');
}

function deps(store: IndexedDbDraftStore) {
  const local = memoryStorage();
  const session = memoryStorage();
  local.setItem('md-editor:theme', 'dark');
  session.setItem('md-editor:oauth-nonce', 'x');
  return {
    local,
    session,
    deps: {
      revoke: vi.fn(async () => undefined),
      stopDrafts: () => store.shutdown(),
      notifyOtherTabs: vi.fn(),
      localStorage: local,
      sessionStorage: session,
      caches: undefined,
      serviceWorker: undefined,
      timeout: 200,
    },
  };
}

describe('登出並清除本機資料（N-SEC-7）', () => {
  it('撤銷 token、刪除草稿資料庫、清除介面偏好，並通知其他分頁', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft);
    const { local, session, deps: d } = deps(store);

    const result = await signOutAndClear('token-1', d);

    expect(result).toEqual({ revoked: true, revokeFailed: false, failed: [] });
    expect(d.revoke).toHaveBeenCalledWith('token-1');
    expect(d.notifyOtherTabs).toHaveBeenCalled();
    expect(await databaseNames()).not.toContain(DB_NAME);
    expect(local.length).toBe(0);
    expect(session.length).toBe(0);
  });

  it('vault 索引（筆記內容的本機副本）與操作記錄也一起刪除；之後背景的索引工作不會把資料庫建回來', async () => {
    const store = new IndexedDbDraftStore();
    const index = new IndexedDbIndexStore();
    await index.commit('v', {
      vault: { id: 'v', pageToken: '1', folders: [['', 'v']], scannedAt: 0 },
      notes: [{ id: 'n', md5: 'x', text: '筆記內容', meta: { links: [], headings: [], tags: [], blocks: [], aliases: [] } }],
    });
    const log = new IndexedDbOpLog();
    await log.record({ at: Date.now(), vaultId: 'v', fileId: 'n', path: '筆記.md', action: 'update', before: 1, after: 2, version: '3' });
    const { deps: d } = deps(store);
    const result = await signOutAndClear(null, {
      ...d,
      stopDrafts: async () => {
        await store.shutdown();
        await index.shutdown();
        await log.shutdown();
      },
    });

    expect(result.failed).toEqual([]);
    expect(await databaseNames()).not.toContain(INDEX_DB_NAME);
    expect(await databaseNames()).not.toContain(OPLOG_DB_NAME);
    await expect(index.commit('v', {})).rejects.toThrow();
    expect(await databaseNames()).not.toContain(INDEX_DB_NAME);
  });

  it('清除之後，關閉中的編輯器寫入草稿也不會把資料庫建回來', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft);
    await signOutAndClear(null, deps(store).deps);

    await store.put({ ...draft, text: '晚到的寫入' });
    await store.delete('f1');
    expect(await databaseNames()).not.toContain(DB_NAME);
  });

  it('沒有 token 時不撤銷，但仍然清除本機資料', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft);
    const { deps: d } = deps(store);

    const result = await signOutAndClear(null, d);

    expect(result).toEqual({ revoked: false, revokeFailed: false, failed: [] });
    expect(d.revoke).not.toHaveBeenCalled();
    expect(await databaseNames()).not.toContain(DB_NAME);
  });

  it('撤銷失敗（例如登入過期）時仍清除本機資料；不算清除失敗，另外標出要自己到 Google 帳戶移除', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft);
    const { local, deps: d } = deps(store);
    d.revoke.mockRejectedValueOnce(new Error('離線'));

    const result = await signOutAndClear('token-1', d);

    expect(result).toEqual({ revoked: false, revokeFailed: true, failed: [] });
    expect(await databaseNames()).not.toContain(DB_NAME);
    expect(local.length).toBe(0);
  });

  it('另一個分頁一直不關閉資料庫連線時，回報草稿沒有清除', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft);
    const other = await openDB(DB_NAME, 1);
    other.addEventListener('versionchange', () => undefined);

    const result = await signOutAndClear(null, deps(store).deps);

    expect(result.failed).toEqual(['本機草稿']);
    other.close();
  });

  it('清除 Service Worker 與快取', async () => {
    const store = new IndexedDbDraftStore();
    const unregister = vi.fn(async () => true);
    const remove = vi.fn(async () => true);
    const { deps: d } = deps(store);

    await signOutAndClear(null, {
      ...d,
      caches: { keys: async () => ['app-v1'], delete: remove } as unknown as CacheStorage,
      serviceWorker: { getRegistrations: async () => [{ unregister }] } as unknown as ServiceWorkerContainer,
    });

    expect(remove).toHaveBeenCalledWith('app-v1');
    expect(unregister).toHaveBeenCalled();
  });
});
