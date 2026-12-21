/**
 * 選擇視窗的資料來源（規格書 F-OPEN-10、F-OPEN-6、F-VAULT-4）：首頁「開啟 vault」「開啟筆記」與手動指定 vault 共用。
 *
 * 目前用 App 內建的資料夾瀏覽器：`drive` 權限本來就能列出資料夾，不需要另外申請 API 金鑰。
 * 「選資料夾／檔案」只經過這個模組的 DriveBrowser 介面，日後改用 `drive.file` 權限時（R3），
 * 換成 Google Picker 只要換掉這一層，畫面與其他程式不用動。
 *
 * 全部都是唯讀查詢（鐵則 S-5）：只列出檔案、查詢是否有 `.obsidian` 資料夾（只查這個名稱，S-24），不寫入 Drive。
 */
import { isMarkdownName } from '../vault/filename';
import { type DriveClient, type FileMeta, FOLDER_MIME, quoteQuery } from './client';

/** 選擇視窗中的一列 */
export interface PickerEntry {
  id: string;
  name: string;
  /** folder＝資料夾、note＝.md 筆記 */
  kind: 'folder' | 'note';
  /** 資料夾裡有 `.obsidian`（Obsidian vault） */
  isVault: boolean;
  /** 搜尋結果用：所在資料夾的 ID（點了可以跳到那個資料夾） */
  parentId: string | null;
  modifiedTime?: string;
}

/** 麵包屑的一層 */
export interface FolderCrumb {
  id: string;
  name: string;
}

export interface DriveBrowser {
  /** 資料夾裡的子資料夾與 .md 筆記（其他檔案不列出），資料夾在前 */
  listFolder(folderId: string): Promise<PickerEntry[]>;
  /** 「與我共用」的資料夾與筆記 */
  listShared(): Promise<PickerEntry[]>;
  /** 用檔名搜尋 .md 筆記（整個雲端硬碟，最多 50 筆） */
  searchNotes(text: string): Promise<PickerEntry[]>;
  /** 用名稱搜尋資料夾（選 vault 用；標出 vault，最多 50 筆） */
  searchFolders(text: string): Promise<PickerEntry[]>;
  /** 從最上層到這個資料夾（含）的路徑；手動指定 vault 時從筆記所在的資料夾開始瀏覽 */
  ancestors(folderId: string): Promise<FolderCrumb[]>;
  /** 這個資料夾有沒有 `.obsidian` */
  hasObsidian(folderId: string): Promise<boolean>;
  /** folderId 是不是 file 的上層資料夾（手動指定 vault 時檢查） */
  contains(folderId: string, file: FileMeta): Promise<boolean>;
}

/** 往上找的最多層數（和 vault 判定一樣） */
const MAX_DEPTH = 30;
/** 一次查詢最多帶幾個上層資料夾（Drive 查詢字串有長度限制） */
const MARK_BATCH = 40;
const SEARCH_LIMIT = 50;


/** 資料夾在前、筆記在後，同類依名稱排序（中文依筆畫／注音的語系順序） */
export function sortEntries(entries: readonly PickerEntry[]): PickerEntry[] {
  return [...entries].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'zh-Hant') : a.kind === 'folder' ? -1 : 1));
}

/**
 * Drive 檔案 → 選擇視窗的一列：只留下資料夾與 .md 筆記；名稱以 `.` 開頭的（`.obsidian`、`.trash`）比照 Obsidian 不列出。
 */
export function toEntries(files: readonly FileMeta[]): PickerEntry[] {
  return files.flatMap((file): PickerEntry[] => {
    if (file.name.startsWith('.')) return [];
    const kind = file.mimeType === FOLDER_MIME ? 'folder' : isMarkdownName(file.name) ? 'note' : null;
    if (!kind) return [];
    const entry: PickerEntry = { id: file.id, name: file.name, kind, isVault: false, parentId: file.parents?.[0] ?? null };
    if (file.modifiedTime) entry.modifiedTime = file.modifiedTime;
    return [entry];
  });
}

type DriveReader = Pick<DriveClient, 'listChildren' | 'query' | 'getMetadata'>;

export function createDriveBrowser(drive: DriveReader): DriveBrowser {
  /** 幫資料夾標上 vault：一次查詢多個資料夾底下有沒有名為 `.obsidian` 的資料夾 */
  async function markVaults(entries: PickerEntry[]): Promise<PickerEntry[]> {
    const folders = entries.filter((entry) => entry.kind === 'folder');
    const vaults = new Set<string>();
    for (let i = 0; i < folders.length; i += MARK_BATCH) {
      const batch = folders.slice(i, i + MARK_BATCH);
      const parents = batch.map((entry) => `${quoteQuery(entry.id)} in parents`).join(' or ');
      const markers = await drive.query(`name = '.obsidian' and mimeType = ${quoteQuery(FOLDER_MIME)} and (${parents})`, {
        limit: 1000,
        orderBy: 'name',
      });
      for (const marker of markers) for (const parent of marker.parents ?? []) vaults.add(parent);
    }
    return entries.map((entry) => (vaults.has(entry.id) ? { ...entry, isVault: true } : entry));
  }

  return {
    async listFolder(folderId) {
      return sortEntries(await markVaults(toEntries(await drive.listChildren(folderId))));
    },
    async listShared() {
      return sortEntries(await markVaults(toEntries(await drive.query('sharedWithMe = true', { limit: 500 }))));
    },
    async searchNotes(text) {
      const words = text.trim();
      if (!words) return [];
      // Drive 的 name contains 是「字首比對」為主，中文也能用；再在這裡只留下 .md
      const found = await drive.query(`name contains ${quoteQuery(words)} and mimeType != ${quoteQuery(FOLDER_MIME)}`, {
        limit: 200,
        orderBy: 'modifiedTime desc',
      });
      return toEntries(found)
        .filter((entry) => entry.kind === 'note')
        .slice(0, SEARCH_LIMIT);
    },
    async searchFolders(text) {
      const words = text.trim();
      if (!words) return [];
      const found = await drive.query(`name contains ${quoteQuery(words)} and mimeType = ${quoteQuery(FOLDER_MIME)}`, {
        limit: SEARCH_LIMIT,
        orderBy: 'name',
      });
      // vault 排在前面
      const marked = await markVaults(toEntries(found).filter((entry) => entry.kind === 'folder'));
      return [...marked.filter((entry) => entry.isVault), ...marked.filter((entry) => !entry.isVault)];
    },
    async ancestors(folderId) {
      const chain: FolderCrumb[] = [];
      let id: string | undefined = folderId;
      for (let depth = 0; id && depth < MAX_DEPTH; depth++) {
        try {
          const folder = await drive.getMetadata(id);
          chain.unshift({ id: folder.id, name: folder.name });
          id = folder.parents?.[0];
        } catch {
          // 再上一層沒有權限（例如別人共用的資料夾）：到這裡為止
          break;
        }
      }
      return chain;
    },
    async hasObsidian(folderId) {
      return (await drive.listChildren(folderId, { name: '.obsidian', foldersOnly: true })).length > 0;
    },
    async contains(folderId, file) {
      let parentId = file.parents?.[0];
      for (let depth = 0; parentId && depth < MAX_DEPTH; depth++) {
        if (parentId === folderId) return true;
        try {
          parentId = (await drive.getMetadata(parentId)).parents?.[0];
        } catch {
          // 再上一層沒有權限（和 ancestors 一樣到這裡為止）：選的資料夾不在可以查到的上層裡
          return false;
        }
      }
      return false;
    },
  };
}
