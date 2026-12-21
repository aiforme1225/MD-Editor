/**
 * 操作記錄（規格書鐵則 S-22、6.4 的 oplog）：App 對 Drive 做的每一次寫入（修改、建立、上傳）都記下來，
 * 包含時間、檔案路徑、動作、檔案大小變化與 Drive 版本，在「操作記錄」面板查看，並連到 Drive 的版本記錄。
 * 萬一 App 改壞了檔案，可以從這裡找出受影響的檔案，再到 Drive 版本記錄還原。
 *
 * 只存在這台電腦的瀏覽器（IndexedDB `md-editor-oplog`），保留最近 90 天；「登出並清除本機資料」會刪除。
 * 公用電腦模式（N-SEC-8）只記在記憶體（記錄裡有筆記路徑），關掉分頁就沒了。
 * 記錄失敗不影響存檔（記錄只是輔助，不能擋住使用者的工作）。
 */
import { t } from '../i18n';
import type { DBSchema, IDBPDatabase } from 'idb';
import { LazyDb } from './lazy-db';

export const OPLOG_DB_NAME = 'md-editor-oplog';
const DB_VERSION = 1;
/** 保留天數 */
export const OPLOG_KEEP_DAYS = 90;

export type OpAction = 'update' | 'create-note' | 'upload' | 'create-folder';

export const ACTION_LABEL: Record<OpAction, string> = {
  update: t('修改內容'),
  'create-note': t('建立筆記'),
  upload: t('上傳附件'),
  'create-folder': t('建立資料夾'),
};

export interface OpEntry {
  /** 自動編號（寫入時才有） */
  id?: number;
  at: number;
  vaultId: string | null;
  fileId: string;
  /** 在 vault 中的路徑（單檔模式時是檔名） */
  path: string;
  action: OpAction;
  /** 寫入前、後的大小（位元組）；建立時沒有「前」 */
  before: number | null;
  after: number | null;
  /** 寫入後 Drive 的版本號 */
  version: string | null;
}

interface Schema extends DBSchema {
  oplog: { key: number; value: OpEntry; indexes: { at: number } };
}

export interface OpLog {
  record(entry: OpEntry): Promise<void>;
  /** 最近的記錄（新的在前面） */
  list(limit?: number): Promise<OpEntry[]>;
}

export class IndexedDbOpLog implements OpLog {
  private readonly lazy = new LazyDb<Schema>(OPLOG_DB_NAME, DB_VERSION, (db) => {
    db.createObjectStore('oplog', { keyPath: 'id', autoIncrement: true }).createIndex('at', 'at');
  });

  private open(): Promise<IDBPDatabase<Schema>> {
    return this.lazy.open();
  }

  /** 記下一次寫入，順便刪掉超過 90 天的記錄；失敗時不丟出錯誤 */
  async record(entry: OpEntry): Promise<void> {
    try {
      const db = await this.open();
      const { id: _id, ...value } = entry;
      await db.add('oplog', value as OpEntry);
      const cutoff = Date.now() - OPLOG_KEEP_DAYS * 24 * 60 * 60 * 1000;
      const tx = db.transaction('oplog', 'readwrite');
      for (let cursor = await tx.store.index('at').openCursor(IDBKeyRange.upperBound(cutoff)); cursor; cursor = await cursor.continue()) {
        await cursor.delete();
      }
      await tx.done;
    } catch {
      // 記錄失敗（例如瀏覽器禁止網站資料）：不影響存檔
    }
  }

  async list(limit = 200): Promise<OpEntry[]> {
    const db = await this.open();
    const entries: OpEntry[] = [];
    for (let cursor = await db.transaction('oplog').store.index('at').openCursor(null, 'prev'); cursor && entries.length < limit; cursor = await cursor.continue()) {
      entries.push(cursor.value);
    }
    return entries;
  }

  /** 登出並清除本機資料時停用並關閉連線 */
  shutdown(): Promise<void> {
    return this.lazy.shutdown();
  }
}

/** 公用電腦模式（N-SEC-8）的操作記錄：只放在記憶體，不在這台電腦留下筆記路徑 */
export class MemoryOpLog implements OpLog {
  private entries: OpEntry[] = [];
  private nextId = 1;
  private stopped = false;

  async record(entry: OpEntry): Promise<void> {
    if (this.stopped) return;
    this.entries.push({ ...entry, id: this.nextId++ });
  }

  async list(limit = 200): Promise<OpEntry[]> {
    if (this.stopped) throw new Error(t('已登出並清除本機資料'));
    return [...this.entries].sort((a, b) => b.at - a.at).slice(0, limit);
  }

  /** 登出並清除本機資料：清空並停用 */
  async shutdown(): Promise<void> {
    this.stopped = true;
    this.entries = [];
  }
}

/** 公用電腦模式：直接讀 localStorage 的設定（和 ui/prefs.ts 同一個鍵，比照 index/store.ts），避免同步模組依賴介面模組 */
function publicComputer(): boolean {
  try {
    return globalThis.localStorage?.getItem('md-editor:publicComputer') === 'true';
  } catch {
    return false;
  }
}

/** 整個 App 共用的操作記錄（公用電腦模式時只放在記憶體） */
export const opLog: IndexedDbOpLog | MemoryOpLog = publicComputer() ? new MemoryOpLog() : new IndexedDbOpLog();

/** 大小變化的文字：「+120 位元組」「-3 位元組」「1.2 KB」 */
export function sizeChange(entry: Pick<OpEntry, 'before' | 'after'>): string {
  const format = (bytes: number) => (Math.abs(bytes) >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : t('{0} 位元組', bytes));
  if (entry.after === null) return '';
  if (entry.before === null) return format(entry.after);
  const diff = entry.after - entry.before;
  return diff === 0 ? t('大小不變') : `${diff > 0 ? '+' : '-'}${format(Math.abs(diff))}`;
}
