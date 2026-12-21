import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decideRestore,
  type Draft,
  type DraftStore,
  DraftWriter,
  IndexedDbDraftStore,
  newNoteDraftId,
} from '../../src/sync/drafts';

function draft(overrides: Partial<Draft> = {}): Draft {
  return {
    fileId: 'f1',
    name: '筆記.md',
    userId: 'u1',
    resourceKey: null,
    text: '本機內容',
    baseText: '原文',
    baseMd5: 'md5-base',
    updatedAt: 1000,
    ...overrides,
  };
}

/** 記錄每次存取的草稿存放處；可以讓寫入延遲完成 */
function memoryStore() {
  const data = new Map<string, Draft>();
  const log: string[] = [];
  let delay = 0;
  const wait = () => (delay ? new Promise<void>((resolve) => setTimeout(resolve, delay)) : Promise.resolve());
  const store: DraftStore = {
    get: async (id) => data.get(id),
    put: async (value) => {
      await wait();
      data.set(value.fileId, value);
      log.push(`put:${value.text}`);
    },
    delete: async (id) => {
      await wait();
      data.delete(id);
      log.push('delete');
    },
    list: async () => [...data.values()],
  };
  return { store, data, log, setDelay: (ms: number) => (delay = ms) };
}

describe('IndexedDbDraftStore', () => {
  it('寫入、讀取、列出（新的在前）、刪除', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft({ fileId: 'a', updatedAt: 1 }));
    await store.put(draft({ fileId: 'b', updatedAt: 2 }));
    expect((await store.get('a'))?.text).toBe('本機內容');
    expect((await store.list()).map((d) => d.fileId)).toEqual(['b', 'a']);
    await store.delete('a');
    expect(await store.get('a')).toBeUndefined();
    await store.delete('b');
    expect(await store.list()).toEqual([]);
  });

  it('同一篇筆記只保留最新的一份', async () => {
    const store = new IndexedDbDraftStore();
    await store.put(draft({ text: '第一次' }));
    await store.put(draft({ text: '第二次' }));
    expect((await store.list()).map((d) => d.text)).toEqual(['第二次']);
    await store.delete('f1');
  });
});

describe('DraftWriter（F-OFF-1、F-OFF-7）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (text: string) => draft({ text });

  it('修改後 300ms 寫入；連續修改只寫最後一次', async () => {
    const { store, log } = memoryStore();
    const writer = new DraftWriter(store, 'f1', { make });
    writer.schedule('A');
    await vi.advanceTimersByTimeAsync(200);
    writer.schedule('AB');
    await vi.advanceTimersByTimeAsync(299);
    expect(log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(['put:AB']);
  });

  it('flush：立刻寫入等待中的草稿', async () => {
    const { store, log } = memoryStore();
    const writer = new DraftWriter(store, 'f1', { make });
    writer.schedule('A');
    await writer.flush();
    expect(log).toEqual(['put:A']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(['put:A']);
  });

  it('clear：取消等待中的寫入並刪除草稿', async () => {
    const { store, data, log } = memoryStore();
    data.set('f1', draft());
    const writer = new DraftWriter(store, 'f1', { make });
    writer.schedule('A');
    await writer.clear();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(['delete']);
    expect(data.has('f1')).toBe(false);
  });

  it('寫入還沒完成就清除：依序執行，草稿不會被晚到的寫入建回來', async () => {
    const { store, data, log, setDelay } = memoryStore();
    setDelay(50);
    const writer = new DraftWriter(store, 'f1', { make });
    writer.schedule('A');
    await vi.advanceTimersByTimeAsync(300);
    const cleared = writer.clear();
    await vi.advanceTimersByTimeAsync(200);
    await cleared;
    expect(log).toEqual(['put:A', 'delete']);
    expect(data.has('f1')).toBe(false);
  });

  it('寫入失敗時回報（畫面就不會說「已存在這台電腦」）', async () => {
    const { store } = memoryStore();
    const results: boolean[] = [];
    const failing: DraftStore = { ...store, put: () => Promise.reject(new Error('QuotaExceededError')) };
    const writer = new DraftWriter(failing, 'f1', { make, onResult: (ok) => results.push(ok) });
    writer.schedule('A');
    await writer.flush();
    await writer.clear();
    expect(results).toEqual([false, true]);
  });
});

describe('DraftWriter：結果回呼出錯', () => {
  it('onResult 丟出錯誤：之後的草稿照樣寫入', async () => {
    const { store, log } = memoryStore();
    const writer = new DraftWriter(store, 'f1', {
      make: (text) => draft({ text }),
      onResult: () => {
        throw new Error('畫面已關閉');
      },
    });
    writer.schedule('A');
    await writer.flush();
    writer.schedule('AB');
    await writer.flush();
    await writer.clear();
    expect(log).toEqual(['put:A', 'put:AB', 'delete']);
  });
});

describe('新筆記在 Drive 建立之前的草稿', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const note = { vaultId: 'v1', name: '新筆記.md', folderId: 'folder1', folderPath: '資料夾' };

  it('代號依資料夾與檔名決定，不會和 Drive 的檔案 ID 混淆', () => {
    expect(newNoteDraftId(note)).toBe('new:folder1/新筆記.md');
    expect(newNoteDraftId({ ...note, folderId: 'folder2' })).not.toBe(newNoteDraftId(note));
  });

  it('建立後改用檔案 ID：舊代號的草稿在已送出的寫入之後才刪除', async () => {
    const { store, data, setDelay } = memoryStore();
    const tempId = newNoteDraftId(note);
    let fileId = '';
    const writer = new DraftWriter(store, () => fileId || tempId, {
      make: (text) => draft({ fileId: fileId || tempId, text, ...(fileId ? {} : { newNote: note }) }),
    });
    setDelay(50);
    writer.schedule('離線時打的內容');
    await vi.advanceTimersByTimeAsync(300);
    // 寫入還沒完成時就建立好了
    fileId = 'created-1';
    void writer.forget(tempId);
    writer.schedule('建立後又改');
    await vi.advanceTimersByTimeAsync(1000);
    expect([...data.keys()]).toEqual(['created-1']);
    expect(data.get('created-1')?.newNote).toBeUndefined();

    const cleared = writer.clear();
    await vi.advanceTimersByTimeAsync(100);
    await cleared;
    expect(data.size).toBe(0);
  });
});

describe('decideRestore：開檔時怎麼處理草稿', () => {
  it('沒有草稿', () => {
    expect(decideRestore(undefined, { text: '原文', md5: 'md5-base' }).kind).toBe('none');
  });

  it('草稿和 Drive 上的內容一樣：已經存回去了，刪除草稿', () => {
    expect(decideRestore(draft({ text: '原文' }), { text: '原文', md5: 'md5-other' }).kind).toBe('stale');
  });

  it('Drive 上的版本沒變：還原草稿', () => {
    expect(decideRestore(draft(), { text: '原文', md5: 'md5-base' }).kind).toBe('restore');
  });

  it('Drive 上的版本被別的裝置改過：衝突，兩邊都不覆蓋', () => {
    expect(decideRestore(draft(), { text: '別人改的', md5: 'md5-new' }).kind).toBe('conflict');
  });

  it('沒有 md5 時改用基準內容比對', () => {
    expect(decideRestore(draft({ baseMd5: null }), { text: '原文', md5: null }).kind).toBe('restore');
    expect(decideRestore(draft({ baseMd5: null }), { text: '別人改的', md5: null }).kind).toBe('conflict');
  });
});
