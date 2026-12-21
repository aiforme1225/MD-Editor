/**
 * vault 索引的本機資料庫（規格書 6.4）：IndexedDB `md-editor-index`，和草稿的資料庫（`md-editor`）分開，
 * 之後改索引的結構時不會動到草稿。
 *
 * - vaults：每個 vault 一筆，記錄資料夾清單、Drive 變更記錄的起點（pageToken）、上次完整掃描的時間
 * - files：vault 裡的檔案（路徑、md5Checksum…）
 * - contents：筆記的文字內容（之後的全文搜尋用）
 * - meta：筆記的解析結果（連結、標題、標籤、區塊 ID、別名）
 * - blobs：嵌入的圖片等附件的快取（規格書 F-ATT-3），超過 200MB 時刪掉最久沒用的
 *
 * 全部只存在這台電腦的瀏覽器裡，不寫入 Vault（鐵則 S-2）；「登出並清除本機資料」會整個刪掉（N-SEC-7）。
 */
import type { DBSchema, IDBPDatabase } from 'idb';
import { LazyDb } from '../sync/lazy-db';
import type { VaultFile } from '../vault/resolve';
import type { NoteMeta } from './parse';
import { NoteCache } from '../sync/note-cache';

export const INDEX_DB_NAME = 'md-editor-index';
/** 2：加上 blobs（附件快取） */
const DB_VERSION = 2;
/** 附件快取的上限（規格書 6.4） */
export const BLOB_CACHE_LIMIT = 200 * 1024 * 1024;

export interface BlobRecord {
  id: string;
  /** 下載時的內容雜湊：和 Drive 上的不同就重新下載 */
  md5: string;
  blob: Blob;
  size: number;
  /** 最後使用的時間（清理時先刪最久沒用的） */
  usedAt: number;
}

export interface VaultRecord {
  id: string;
  /** Drive 變更記錄的起點：下次從這裡開始查有哪些檔案變了 */
  pageToken: string | null;
  /** 資料夾路徑（根目錄是空字串）→ 資料夾 ID */
  folders: [string, string][];
  /** 同一層有同名資料夾的路徑（舊版記錄沒有這個欄位） */
  duplicateFolders?: string[];
  /** 上次更新索引的時間 */
  scannedAt: number;
}

export interface FileRecord extends VaultFile {
  vaultId: string;
}

export interface NoteRecord {
  id: string;
  vaultId: string;
  /** 解析時的內容雜湊；和 Drive 上的 md5Checksum 不同就要重新下載 */
  md5: string;
  text: string;
  meta: NoteMeta;
}

interface Schema extends DBSchema {
  vaults: { key: string; value: VaultRecord };
  files: { key: string; value: FileRecord; indexes: { vaultId: string } };
  contents: { key: string; value: { id: string; vaultId: string; md5: string; text: string }; indexes: { vaultId: string } };
  meta: { key: string; value: { id: string; vaultId: string; md5: string; meta: NoteMeta }; indexes: { vaultId: string } };
  blobs: { key: string; value: BlobRecord; indexes: { usedAt: number } };
}

/** 讀回來的索引（不含筆記內容：內容只在全文搜尋時才讀） */
export interface IndexSnapshot {
  vault: VaultRecord;
  files: VaultFile[];
  /** fileId → 解析時的 md5 與解析結果 */
  metas: Map<string, { md5: string; meta: NoteMeta }>;
}

export interface IndexUpdate {
  vault?: VaultRecord;
  /** 新增或更新的檔案 */
  files?: VaultFile[];
  /** 已經不在 vault 裡的檔案（從索引移除，不影響 Drive 上的檔案） */
  removed?: string[];
  /** 新下載並解析的筆記 */
  notes?: Omit<NoteRecord, 'vaultId'>[];
}

export interface IndexStore {
  load(vaultId: string): Promise<IndexSnapshot | null>;
  commit(vaultId: string, update: IndexUpdate): Promise<void>;
  /** 某個 vault 所有筆記的內容（fileId → 文字），未連結的提及等需要全文時才讀 */
  loadContents(vaultId: string): Promise<Map<string, string>>;
}

export class IndexedDbIndexStore implements IndexStore {
  /** 登出並清除本機資料後停用，避免背景的索引工作把資料寫回來 */
  private readonly lazy = new LazyDb<Schema>(INDEX_DB_NAME, DB_VERSION, (db, oldVersion) => {
    if (oldVersion < 1) {
      db.createObjectStore('vaults', { keyPath: 'id' });
      db.createObjectStore('files', { keyPath: 'id' }).createIndex('vaultId', 'vaultId');
      db.createObjectStore('contents', { keyPath: 'id' }).createIndex('vaultId', 'vaultId');
      db.createObjectStore('meta', { keyPath: 'id' }).createIndex('vaultId', 'vaultId');
    }
    if (oldVersion < 2) db.createObjectStore('blobs', { keyPath: 'id' }).createIndex('usedAt', 'usedAt');
  });

  private open(): Promise<IDBPDatabase<Schema>> {
    return this.lazy.open();
  }

  async load(vaultId: string): Promise<IndexSnapshot | null> {
    const db = await this.open();
    const tx = db.transaction(['vaults', 'files', 'meta'], 'readonly');
    const [vault, files, metas] = await Promise.all([
      tx.objectStore('vaults').get(vaultId),
      tx.objectStore('files').index('vaultId').getAll(vaultId),
      tx.objectStore('meta').index('vaultId').getAll(vaultId),
    ]);
    if (!vault) return null;
    return {
      vault,
      files: files.map(({ vaultId: _vaultId, ...file }) => file).sort((a, b) => a.path.localeCompare(b.path)),
      metas: new Map(metas.map((item) => [item.id, { md5: item.md5, meta: item.meta }])),
    };
  }

  async loadContents(vaultId: string): Promise<Map<string, string>> {
    const db = await this.open();
    const items = await db.getAllFromIndex('contents', 'vaultId', vaultId);
    return new Map(items.map((item) => [item.id, item.text]));
  }

  /** 一次寫入（同一個交易）：中途失敗時整批不寫，索引不會只更新一半 */
  async commit(vaultId: string, update: IndexUpdate): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(['vaults', 'files', 'contents', 'meta'], 'readwrite');
    const writes: Promise<unknown>[] = [];
    if (update.vault) writes.push(tx.objectStore('vaults').put(update.vault));
    for (const file of update.files ?? []) writes.push(tx.objectStore('files').put({ ...file, vaultId }));
    for (const id of update.removed ?? []) {
      writes.push(tx.objectStore('files').delete(id), tx.objectStore('contents').delete(id), tx.objectStore('meta').delete(id));
    }
    for (const note of update.notes ?? []) {
      writes.push(
        tx.objectStore('contents').put({ id: note.id, vaultId, md5: note.md5, text: note.text }),
        tx.objectStore('meta').put({ id: note.id, vaultId, md5: note.md5, meta: note.meta }),
      );
    }
    await Promise.all([...writes, tx.done]);
  }

  /** 讀出快取的附件；內容雜湊不同（Drive 上已經換了）時當作沒有 */
  async getBlob(id: string, md5: string): Promise<Blob | null> {
    const db = await this.open();
    const record = await db.get('blobs', id);
    if (!record || record.md5 !== md5) return null;
    // 更新最後使用時間（失敗也沒關係）
    void db.put('blobs', { ...record, usedAt: Date.now() }).catch(() => undefined);
    return record.blob;
  }

  /** 讀出快取（不比對內容雜湊，回傳存入時的雜湊讓呼叫端自己判斷）：筆記快取用，切換筆記時先顯示再背景核對 */
  async getLatestBlob(id: string): Promise<{ md5: string; blob: Blob } | null> {
    const db = await this.open();
    const record = await db.get('blobs', id);
    if (!record) return null;
    void db.put('blobs', { ...record, usedAt: Date.now() }).catch(() => undefined);
    return { md5: record.md5, blob: record.blob };
  }

  /** 存入附件快取，超過上限時從最久沒用的開始刪 */
  async putBlob(id: string, md5: string, blob: Blob): Promise<void> {
    if (blob.size > BLOB_CACHE_LIMIT / 4) return;
    const db = await this.open();
    await db.put('blobs', { id, md5, blob, size: blob.size, usedAt: Date.now() });
    // 快取總大小記在記憶體（第一次才掃一遍）：沒超過上限就不用讀出所有記錄（筆記快取每次開檔、存檔都會寫）。
    // 取代既有的同一筆時會多算一點，最多只是提早做一次真正的計算
    if (this.blobTotal !== null) {
      this.blobTotal += blob.size;
      if (this.blobTotal <= BLOB_CACHE_LIMIT) return;
    }
    const all = await db.getAllFromIndex('blobs', 'usedAt');
    let total = all.reduce((sum, item) => sum + item.size, 0);
    const tx = db.transaction('blobs', 'readwrite');
    for (const item of all) {
      if (total <= BLOB_CACHE_LIMIT) break;
      if (item.id === id) continue;
      void tx.store.delete(item.id);
      total -= item.size;
    }
    await tx.done;
    this.blobTotal = total;
  }

  /** 附件與筆記快取的總大小（位元組）；null＝還沒算過 */
  private blobTotal: number | null = null;

  /** 清除某個 vault 在這台電腦的索引（從 vault 清單移除時，F-VAULT-4）；不會動到 Drive */
  async deleteVault(vaultId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(['vaults', 'files', 'contents', 'meta'], 'readwrite');
    await tx.objectStore('vaults').delete(vaultId);
    for (const name of ['files', 'contents', 'meta'] as const) {
      for (let cursor = await tx.objectStore(name).index('vaultId').openCursor(vaultId); cursor; cursor = await cursor.continue()) {
        await cursor.delete();
      }
    }
    await tx.done;
  }

  shutdown(): Promise<void> {
    return this.lazy.shutdown();
  }
}

/**
 * 只放在記憶體的索引（公用電腦模式，N-SEC-8）：關掉分頁就沒了，這台電腦不留下筆記內容。
 * 附件快取不存（每次重新下載）。
 */
export class MemoryIndexStore implements IndexStore {
  private readonly vaults = new Map<string, VaultRecord>();
  /** 檔案（刻意不命名為 files：tests/safety 的靜態檢查會把「files 加上 delete 呼叫」視為 Drive 的刪除 API） */
  private readonly fileRecords = new Map<string, FileRecord>();
  private readonly notes = new Map<string, NoteRecord>();

  async load(vaultId: string): Promise<IndexSnapshot | null> {
    const vault = this.vaults.get(vaultId);
    if (!vault) return null;
    const files = [...this.fileRecords.values()].filter((file) => file.vaultId === vaultId).map(({ vaultId: _vaultId, ...file }) => file);
    const metas = new Map(
      [...this.notes.values()].filter((note) => note.vaultId === vaultId).map((note) => [note.id, { md5: note.md5, meta: note.meta }]),
    );
    return { vault, files: files.sort((a, b) => a.path.localeCompare(b.path)), metas };
  }

  async commit(vaultId: string, update: IndexUpdate): Promise<void> {
    if (update.vault) this.vaults.set(vaultId, update.vault);
    for (const file of update.files ?? []) this.fileRecords.set(file.id, { ...file, vaultId });
    for (const id of update.removed ?? []) {
      this.fileRecords.delete(id);
      this.notes.delete(id);
    }
    for (const note of update.notes ?? []) this.notes.set(note.id, { ...note, vaultId });
  }

  async loadContents(vaultId: string): Promise<Map<string, string>> {
    return new Map([...this.notes.values()].filter((note) => note.vaultId === vaultId).map((note) => [note.id, note.text]));
  }

  async getBlob(): Promise<Blob | null> {
    return null;
  }

  async getLatestBlob(): Promise<{ md5: string; blob: Blob } | null> {
    return null;
  }

  async deleteVault(vaultId: string): Promise<void> {
    this.vaults.delete(vaultId);
    for (const [id, file] of this.fileRecords) if (file.vaultId === vaultId) this.fileRecords.delete(id);
    for (const [id, note] of this.notes) if (note.vaultId === vaultId) this.notes.delete(id);
  }

  async putBlob(): Promise<void> {}

  async shutdown(): Promise<void> {
    this.vaults.clear();
    this.fileRecords.clear();
    this.notes.clear();
  }
}

/** 公用電腦模式（N-SEC-8）：直接讀 localStorage 的設定（和 ui/prefs.ts 同一個鍵），避免索引模組依賴介面模組 */
function publicComputer(): boolean {
  try {
    return globalThis.localStorage?.getItem('md-editor:publicComputer') === 'true';
  } catch {
    return false;
  }
}

/** 整個 App 共用的索引資料庫（公用電腦模式時只放在記憶體） */
export const indexStore: IndexedDbIndexStore | MemoryIndexStore = publicComputer() ? new MemoryIndexStore() : new IndexedDbIndexStore();

/** 筆記快取（切換筆記時先顯示，背景再跟 Drive 核對）：持久層和附件快取共用這個資料庫 */
export const noteCache = new NoteCache(indexStore);
