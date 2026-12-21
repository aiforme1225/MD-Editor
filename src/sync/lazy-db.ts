/**
 * IndexedDB 連線的共用開關：草稿（drafts.ts）、操作記錄（oplog.ts）、vault 索引（index/store.ts）都用這個。
 * - 第一次用到時才開啟資料庫；開啟失敗（例如瀏覽器禁止網站資料）時下次再試
 * - 登出並清除本機資料（N-SEC-7）時 shutdown()：停用並關閉連線（連線沒關閉時，資料庫刪不掉），
 *   之後的讀寫一律失敗，避免還在背景工作的程式把資料寫回來
 * 只存在這台電腦的瀏覽器，不在 Vault 建立任何檔案（鐵則 S-2）。
 */
import { t } from '../i18n';
import { type DBSchema, type IDBPDatabase, type OpenDBCallbacks, openDB } from 'idb';

export class LazyDb<S extends DBSchema> {
  private db: Promise<IDBPDatabase<S>> | null = null;
  private stoppedFlag = false;

  constructor(
    private readonly name: string,
    private readonly version: number,
    private readonly upgrade: OpenDBCallbacks<S>['upgrade'],
  ) {}

  /** 已登出並清除本機資料：不再讀寫 */
  get stopped(): boolean {
    return this.stoppedFlag;
  }

  open(): Promise<IDBPDatabase<S>> {
    if (this.stoppedFlag) return Promise.reject(new Error(t('已登出並清除本機資料')));
    this.db ??= openDB<S>(this.name, this.version, { upgrade: this.upgrade });
    // 開啟失敗時下次再試
    this.db.catch(() => (this.db = null));
    return this.db;
  }

  /** 停用並關閉資料庫連線 */
  async shutdown(): Promise<void> {
    this.stoppedFlag = true;
    const db = this.db;
    this.db = null;
    if (db) (await db.catch(() => null))?.close();
  }
}
