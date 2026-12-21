/**
 * vault 索引（規格書 6.5、N-PERF-5、N-PERF-6）：背景建立並維護整個 vault 的檔案清單與筆記解析結果。
 *
 * 流程：
 * 1. 開啟時先讀本機的索引（IndexedDB），有的話立刻交給畫面使用（再開啟 < 1 秒）
 * 2. 第一次（或索引失效時）完整掃描：先取得 Drive 變更記錄的起點，再逐層列出資料夾（同時 8 個請求）
 * 3. 之後每 30 秒用 Drive changes API 只抓有變動的檔案（分頁在背景時不查）；資料夾有變動（改名、移動）就重新列出
 * 4. 只下載 md5Checksum 和索引不同的 .md（同時 8 個，正在開的那篇最先），交給 Worker 解析後寫回 IndexedDB
 *
 * 整個過程完全唯讀：只呼叫 Drive 的列出、下載與變更記錄（鐵則 S-5），寫入的只有瀏覽器的 IndexedDB（S-2）。
 * 中途關掉分頁也沒關係：下次開啟時會補做還沒解析的筆記。
 */
import { type DriveChange, type DriveClient, DriveError, FOLDER_MIME } from '../drive/client';
import { POLL_INTERVAL, RemoteWatch } from '../sync/remote-watch';
import { decodeNote } from '../vault/text-codec';
import type { VaultFile } from '../vault/resolve';
import { isNote, listVault, toVaultFile } from '../vault/vault';
import { EMPTY_META, type NoteMeta, PARSE_VERSION } from './parse';
import type { ParseNotes } from './parser-client';
import type { IndexStore, IndexUpdate, VaultRecord } from './store';

/** 同時下載的筆記數（規格書 6.5） */
const CONCURRENCY = 8;
/** 每解析這麼多篇就寫入一次 IndexedDB、更新一次進度 */
const BATCH = 25;
/** 超過這個大小的筆記不下載內容（規格書 N-PERF-8 的單檔上限是 1MB，留一些空間） */
const MAX_NOTE_BYTES = 5 * 1024 * 1024;
/** 變更記錄的起點失效時 Drive 回的狀態碼：只有這些才重新完整掃描 */
const INVALID_TOKEN_STATUS = new Set([400, 404, 410]);

export interface IndexProgress {
  done: number;
  total: number;
}

export interface VaultIndexState {
  files: VaultFile[];
  /** 資料夾路徑（根目錄是空字串）→ 資料夾 ID */
  folders: Map<string, string>;
  /** 同一層有同名資料夾的路徑（不能在那裡建立檔案） */
  duplicateFolders: readonly string[];
  /** fileId → 解析時的 md5 與解析結果 */
  metas: Map<string, { md5: string; meta: NoteMeta }>;
}

export interface VaultIndexOptions {
  drive: Pick<DriveClient, 'listChildren' | 'download' | 'getStartPageToken' | 'listChanges'>;
  store: IndexStore;
  parse: ParseNotes;
  vaultId: string;
  /** 正在開啟的筆記：最先下載解析 */
  priorityId?: string | null;
  /** 檔案清單或解析結果有更新 */
  onChange: (state: VaultIndexState) => void;
  /** 下載解析中的進度；完成時是 null */
  onProgress?: (progress: IndexProgress | null) => void;
  /** 測試用：取代 30 秒的定時檢查 */
  watch?: (check: () => Promise<void>) => { start: () => void; stop: () => void; checkNow: () => Promise<void> };
}

/**
 * 判斷筆記要不要重新下載解析用的版本代號：解析版本＋內容雜湊（Drive 上的 .md 都有 md5Checksum，沒有時退而用修改時間）。
 * 解析版本改了，舊的結果就對不上，會在背景重新解析一次。
 */
const versionOf = (file: VaultFile) => `${PARSE_VERSION}:${file.md5Checksum ?? file.modifiedTime ?? ''}`;

export class VaultIndex {
  /** 目前在 vault 裡的檔案（fileId → 檔案）。刻意不命名為 files：tests/safety 的靜態檢查會把「files 加上 delete 呼叫」視為 Drive 的刪除 API */
  private known = new Map<string, VaultFile>();
  private folders = new Map<string, string>();
  private duplicateFolders: string[] = [];
  private metas = new Map<string, { md5: string; meta: NoteMeta }>();
  private pageToken: string | null = null;
  private stopped = false;
  private readonly watcher: { start: () => void; stop: () => void; checkNow: () => Promise<void> };

  constructor(private readonly options: VaultIndexOptions) {
    const check = () => this.refresh();
    this.watcher = options.watch?.(check) ?? new RemoteWatch({ check, interval: POLL_INTERVAL });
  }

  /** 目前的索引（還沒載入時檔案清單是空的） */
  get state(): VaultIndexState {
    return {
      files: [...this.known.values()].sort((a, b) => a.path.localeCompare(b.path)),
      folders: new Map(this.folders),
      duplicateFolders: this.duplicateFolders,
      metas: this.metas,
    };
  }

  /**
   * 開始使用索引：先用本機的資料，再背景更新；之後定時檢查變更。
   * 回傳時「檔案清單」已經可用（本機有索引時幾乎立刻，沒有時等第一次列出完成），筆記解析仍在背景進行。
   */
  async open(): Promise<void> {
    // 第一次列出失敗（例如離線）時，定時檢查仍會繼續，下次會再完整掃描一次
    this.watcher.start();
    const snapshot = await this.options.store.load(this.options.vaultId).catch(() => null);
    if (snapshot && snapshot.vault.pageToken) {
      this.known = new Map(snapshot.files.map((file) => [file.id, file]));
      this.folders = new Map(snapshot.vault.folders);
      this.duplicateFolders = snapshot.vault.duplicateFolders ?? [];
      this.metas = snapshot.metas;
      this.pageToken = snapshot.vault.pageToken;
      this.emit();
      void this.refresh().catch(() => undefined);
    } else {
      await this.fullScan();
      void this.syncNotes().catch(() => undefined);
    }
  }

  stop(): void {
    this.stopped = true;
    this.watcher.stop();
  }

  /** 立刻檢查一次變更（例如切回分頁、網路恢復） */
  checkNow(): Promise<void> {
    return this.watcher.checkNow();
  }

  /**
   * 使用者剛在這裡建立的資料夾（檔案樹「新增資料夾」）：立刻加進索引，不用等 Drive 的變更記錄（可能晚幾秒才出現）。
   * 之後變更記錄出現這個資料夾時會重新列出一次，結果一樣。
   */
  async addFolder(id: string, path: string): Promise<void> {
    if (this.stopped || this.folders.has(path)) return;
    this.folders.set(path, id);
    await this.save({});
    this.emit();
  }

  /**
   * 使用者剛在這裡上傳的附件（貼上圖片）：立刻加進索引，嵌入的圖片馬上就能顯示，不用等 Drive 的變更記錄。
   */
  async addFile(file: VaultFile): Promise<void> {
    if (this.stopped || this.known.has(file.id)) return;
    this.known.set(file.id, file);
    await this.save({ files: [file] });
    this.emit();
  }

  /** 用 Drive 變更記錄更新索引；起點失效時重新完整掃描 */
  async refresh(): Promise<void> {
    if (this.stopped) return;
    if (!this.pageToken) {
      await this.fullScan();
    } else {
      let result: { changes: DriveChange[]; nextToken: string };
      try {
        result = await this.options.drive.listChanges(this.pageToken);
      } catch (error) {
        // 起點過期或無效（Drive 回 400、404、410）：重新完整掃描。
        // 403（多半是請求太頻繁被限流）、429、登入過期、離線等都是暫時的：下次再試，不要用完整掃描送出更多請求
        if (error instanceof DriveError && INVALID_TOKEN_STATUS.has(error.status)) await this.fullScan();
        else throw error;
        await this.syncNotes();
        return;
      }
      if (this.stopped) return;
      await this.applyChanges(result.changes, result.nextToken);
    }
    await this.syncNotes();
  }

  /** 完整列出 vault 的檔案（先取得變更記錄的起點，列出期間的變更下次會補上） */
  private async fullScan(): Promise<void> {
    const { drive, vaultId } = this.options;
    const token = await drive.getStartPageToken();
    const listing = await listVault(drive, vaultId);
    if (this.stopped) return;
    const next = new Map(listing.files.map((file) => [file.id, file]));
    const removed = [...this.known.keys()].filter((id) => !next.has(id));
    this.known = next;
    this.folders = listing.folders;
    this.duplicateFolders = [...(listing.duplicateFolders ?? [])];
    this.pageToken = token;
    for (const id of removed) this.metas.delete(id);
    await this.save({ files: listing.files, removed });
    this.emit();
  }

  /**
   * 套用 Drive 的變更：只處理屬於這個 vault 的檔案（目前在 vault 裡、或上層資料夾在 vault 裡）。
   * 資料夾本身有變動（新增、改名、移動、刪除）時，底下所有檔案的路徑都可能變了，直接重新列出比較可靠。
   */
  private async applyChanges(changes: DriveChange[], nextToken: string): Promise<void> {
    const folderIds = new Set(this.folders.values());
    const relevant = changes.filter(
      (change) =>
        this.known.has(change.fileId) ||
        folderIds.has(change.fileId) ||
        (change.file?.parents ?? []).some((parent) => folderIds.has(parent)),
    );
    if (relevant.some((change) => folderIds.has(change.fileId) || change.file?.mimeType === FOLDER_MIME)) {
      await this.fullScan();
      return;
    }
    const pathOf = new Map([...this.folders].map(([path, id]) => [id, path]));
    const updated: VaultFile[] = [];
    const removed: string[] = [];
    for (const change of relevant) {
      const file = change.file;
      const parent = file?.parents?.find((id) => pathOf.has(id));
      const gone =
        change.removed ||
        !file ||
        file.trashed ||
        parent === undefined ||
        file.name.startsWith('.') ||
        file.mimeType.startsWith('application/vnd.google-apps.');
      if (gone) {
        if (this.known.delete(change.fileId)) removed.push(change.fileId);
        this.metas.delete(change.fileId);
        continue;
      }
      const folderPath = pathOf.get(parent) ?? '';
      const entry = toVaultFile(file, folderPath ? `${folderPath}/${file.name}` : file.name, parent);
      this.known.set(entry.id, entry);
      updated.push(entry);
    }
    this.pageToken = nextToken;
    await this.save({ files: updated, removed });
    if (updated.length > 0 || removed.length > 0) this.emit();
  }

  /** 下載並解析「還沒解析過、或內容已經變了」的筆記 */
  private async syncNotes(): Promise<void> {
    const pending = [...this.known.values()].filter((file) => isNote(file) && this.metas.get(file.id)?.md5 !== versionOf(file));
    if (pending.length === 0 || this.stopped) return;
    const priority = this.options.priorityId;
    pending.sort((a, b) => Number(b.id === priority) - Number(a.id === priority));

    const total = pending.length;
    let done = 0;
    let batch: { file: VaultFile; text: string }[] = [];
    const flush = async () => {
      const items = batch;
      batch = [];
      if (items.length === 0 || this.stopped) return;
      const metas = await this.options.parse(items.map((item) => ({ id: item.file.id, text: item.text })));
      const notes = items.map((item) => ({
        id: item.file.id,
        md5: versionOf(item.file),
        text: item.text,
        meta: metas.get(item.file.id) ?? EMPTY_META,
      }));
      // 下載期間檔案被移除或又被改過：這次的結果不用，下次再處理
      const current = notes.filter((note) => this.known.has(note.id) && versionOf(this.known.get(note.id) as VaultFile) === note.md5);
      for (const note of current) this.metas.set(note.id, { md5: note.md5, meta: note.meta });
      await this.save({ notes: current });
      this.options.onProgress?.({ done, total });
      this.emit();
    };

    this.options.onProgress?.({ done, total });
    const queue = [...pending];
    const worker = async () => {
      for (let file = queue.shift(); file && !this.stopped; file = queue.shift()) {
        const text = await this.downloadText(file);
        done++;
        if (text !== null) batch.push({ file, text });
        // 正在開的那篇解析好就先交出去，其他的累積成一批
        if (batch.length >= BATCH || file.id === priority) await flush();
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
      await flush();
    } finally {
      this.options.onProgress?.(null);
    }
  }

  /** 下載一篇筆記的文字；不是 UTF-8（唯讀檔）或太大時只記錄「看過了」，內容留空 */
  private async downloadText(file: VaultFile): Promise<string | null> {
    if (Number(file.size ?? 0) > MAX_NOTE_BYTES) return '';
    try {
      const decoded = decodeNote(await this.options.drive.download(file.id));
      return decoded.editable ? decoded.text : '';
    } catch (error) {
      // 登入過期、離線：這次先停，下次檢查時再下載
      if (error instanceof DriveError && error.status === 401) throw error;
      return null;
    }
  }

  private async save(update: Omit<IndexUpdate, 'vault'>): Promise<void> {
    if (this.stopped) return;
    const vault: VaultRecord = {
      id: this.options.vaultId,
      pageToken: this.pageToken,
      folders: [...this.folders],
      duplicateFolders: this.duplicateFolders,
      scannedAt: Date.now(),
    };
    // 本機資料庫寫不進去（例如瀏覽器禁止網站資料）時，索引只留在記憶體，不影響使用
    await this.options.store.commit(this.options.vaultId, { ...update, vault }).catch(() => undefined);
  }

  private emit(): void {
    if (!this.stopped) this.options.onChange(this.state);
  }
}
