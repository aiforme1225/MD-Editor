/**
 * 本機草稿（規格書 F-OFF-1、F-OFF-4、F-OFF-7、F-CONF-7）。
 *
 * 每次修改後 300ms 把內容與「基準版本」（開檔或上次存檔時 Drive 上的版本）寫進瀏覽器的 IndexedDB，
 * 分頁意外關閉、當機或離線時修改都不會遺失；存回 Drive 成功後刪除草稿。
 * 草稿只存在這台電腦的瀏覽器裡，不會在 Vault 建立任何檔案（鐵則 S-2）。
 */
import type { DBSchema, IDBPDatabase } from 'idb';
import { LazyDb } from './lazy-db';

export const DRAFT_DELAY = 300;

/** 還沒在 Drive 建立的新筆記（F-LINK-3）：重新開啟時要用的資訊，和 ui/routes.ts 的 NewNote 相同 */
export interface NewNoteRef {
  vaultId: string;
  name: string;
  folderId: string;
  folderPath: string;
}

export interface Draft {
  /** Drive 的檔案 ID；還沒建立的新筆記用 newNoteDraftId() 產生的代號 */
  fileId: string;
  /** 檔名，首頁列出未上傳的草稿時顯示 */
  name: string;
  /** 重新開啟這篇筆記時需要（登入的帳號提示、resource key） */
  userId: string | null;
  resourceKey: string | null;
  /** 本機（編輯器中）的內容 */
  text: string;
  /** 基準版本：草稿是根據 Drive 上的哪個版本修改的 */
  baseText: string;
  baseMd5: string | null;
  updatedAt: number;
  /** 還沒在 Drive 建立的新筆記 */
  newNote?: NewNoteRef;
}

/** 新筆記在建立之前的草稿代號：同一個資料夾的同一個檔名共用一份 */
export function newNoteDraftId(note: NewNoteRef): string {
  return `new:${note.folderId}/${note.name}`;
}

export interface DraftStore {
  get(fileId: string): Promise<Draft | undefined>;
  put(draft: Draft): Promise<void>;
  delete(fileId: string): Promise<void>;
  list(): Promise<Draft[]>;
}

interface Schema extends DBSchema {
  drafts: { key: string; value: Draft };
}

export const DB_NAME = 'md-editor';
const DB_VERSION = 1;

/** IndexedDB 中的草稿。第一次用到時才開啟資料庫 */
export class IndexedDbDraftStore implements DraftStore {
  /** 登出並清除本機資料後停用：不再讀寫，避免關閉中的編輯器把草稿寫回來 */
  private readonly lazy = new LazyDb<Schema>(DB_NAME, DB_VERSION, (db) => {
    if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'fileId' });
  });

  private open(): Promise<IDBPDatabase<Schema>> {
    return this.lazy.open();
  }

  async get(fileId: string): Promise<Draft | undefined> {
    return (await this.open()).get('drafts', fileId);
  }

  async put(draft: Draft): Promise<void> {
    if (this.lazy.stopped) return;
    await (await this.open()).put('drafts', draft);
  }

  async delete(fileId: string): Promise<void> {
    if (this.lazy.stopped) return;
    await (await this.open()).delete('drafts', fileId);
  }

  async list(): Promise<Draft[]> {
    const drafts = await (await this.open()).getAll('drafts');
    return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** 停用並關閉資料庫連線（N-SEC-7）：連線沒關閉時，資料庫刪不掉 */
  shutdown(): Promise<void> {
    return this.lazy.shutdown();
  }
}

/** 整個 App 共用的草稿存放處 */
export const draftStore = new IndexedDbDraftStore();

type Timer = ReturnType<typeof setTimeout>;

export interface DraftWriterOptions {
  /** 用目前的內容與基準版本組出草稿 */
  make: (text: string) => Draft;
  /** 寫入或刪除的結果；失敗時畫面不能說「已存在本機」 */
  onResult?: (ok: boolean, error?: unknown) => void;
  delay?: number;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

/**
 * 編輯中的草稿寫入：修改後 300ms 寫入（F-OFF-1），存回 Drive 後清除（F-OFF-7）。
 * 寫入與刪除依序執行，不會發生「先刪除、晚到的寫入又把草稿建回來」。
 */
export class DraftWriter {
  private pending: string | null = null;
  private timer: Timer | null = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly setTimer: (fn: () => void, ms: number) => Timer;
  private readonly clearTimer: (timer: Timer) => void;

  /**
   * @param fileId 草稿的代號；新筆記建立後代號會改變（從新筆記代號變成檔案 ID），所以也可以傳函式
   */
  constructor(
    private readonly store: DraftStore,
    private readonly fileId: string | (() => string),
    private readonly options: DraftWriterOptions,
  ) {
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer));
  }

  /** 內容改變時呼叫 */
  schedule(text: string): void {
    this.pending = text;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => void this.flush(), this.options.delay ?? DRAFT_DELAY);
  }

  /** 立刻寫入還在等待的草稿（切到別的分頁、關閉分頁前） */
  flush(): Promise<void> {
    this.cancelTimer();
    const text = this.pending;
    this.pending = null;
    if (text === null) return this.queue;
    return this.enqueue(() => this.store.put(this.options.make(text)));
  }

  /** 已經存回 Drive（或捨棄修改）：取消等待中的寫入並刪除草稿 */
  clear(): Promise<void> {
    this.cancelTimer();
    this.pending = null;
    const id = this.id();
    return this.enqueue(() => this.store.delete(id));
  }

  /** 刪除舊代號的草稿（新筆記建立後），排在已經送出的寫入之後 */
  forget(fileId: string): Promise<void> {
    return this.enqueue(() => this.store.delete(fileId));
  }

  private id(): string {
    return typeof this.fileId === 'function' ? this.fileId() : this.fileId;
  }

  private cancelTimer(): void {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).then(
      () => this.report(true),
      (error: unknown) => this.report(false, error),
    );
    return this.queue;
  }

  /** 通知結果；回呼本身出錯也不能讓佇列停在失敗狀態，否則之後的草稿都不會再寫入 */
  private report(ok: boolean, error?: unknown): void {
    try {
      this.options.onResult?.(ok, error);
    } catch {
      // 例如畫面已經關閉：忽略
    }
  }
}

export type RestoreDecision =
  /** 沒有草稿 */
  | { kind: 'none' }
  /** 草稿內容和 Drive 上的一樣（其實已經存回去了）：刪除草稿 */
  | { kind: 'stale' }
  /** Drive 上的版本沒變：還原草稿，讓使用者決定存回或捨棄（F-OFF-4） */
  | { kind: 'restore'; draft: Draft }
  /** Drive 上的版本之後也被改過：還原草稿並當成衝突處理，兩邊都不覆蓋（F-CONF-7） */
  | { kind: 'conflict'; draft: Draft };

/** 開檔時，依草稿與 Drive 上目前的版本決定怎麼處理 */
export function decideRestore(
  draft: Draft | undefined,
  remote: { text: string; md5: string | null | undefined },
): RestoreDecision {
  if (!draft) return { kind: 'none' };
  if (draft.text === remote.text) return { kind: 'stale' };
  const unchanged = draft.baseMd5 && remote.md5 ? draft.baseMd5 === remote.md5 : draft.baseText === remote.text;
  return unchanged ? { kind: 'restore', draft } : { kind: 'conflict', draft };
}
