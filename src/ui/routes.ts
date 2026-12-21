/**
 * 網址（規格書 F-OPEN-2、F-OPEN-7、F-LINK-2、F-LINK-3）：
 * - `/open?state=…`：從 Drive「開啟工具」進來
 * - `/v/<vaultId>/f/<fileId>`：vault 中的筆記；開檔後把網址換成這個，重新整理或加入書籤都能回到同一篇
 * - `/f/<fileId>`：不在 vault 裡的檔案（單檔模式）
 * - `/v/<vaultId>/new?name=…&folder=…`：點擊未建立的筆記連結，開始輸入才建立檔案
 * - `/v/<vaultId>`：只開 vault、還沒選筆記（從首頁開啟，F-OPEN-10）：顯示檔案樹與歡迎畫面
 * - `/help`：使用說明（不用登入）
 * 查詢參數：`u` 登入帳號提示（Drive 的 userId）、`k` resource key、`h` 要捲動到的標題、`b` 區塊 ID、
 * `l` 要捲動到的行（從 0 起算，從反向連結點過來時）。
 */
import { t } from '../i18n';
import { type DriveOpenState, parseDriveCreate, parseDriveState } from '../drive/state';

export interface Jump {
  heading: string | null;
  block: string | null;
  /** 行號（從 0 起算）：反向連結點過來時，跳到提及這篇的那一行 */
  line?: number | null;
}

export interface NewNote {
  vaultId: string;
  /** 檔名（含 .md） */
  name: string;
  folderId: string;
  /** 資料夾在 vault 中的路徑（根目錄是空字串） */
  folderPath: string;
}

/** 站內切換筆記時，已經知道的 vault 與檔案路徑（來自 vault 索引），新的編輯器不用再往上找 vault */
export interface VaultHint {
  vaultId: string;
  vaultName: string;
  /** 檔案在 vault 中的路徑；新筆記是建立後的路徑 */
  filePath: string;
}

export type Route =
  | { kind: 'home' }
  /** 使用說明（Help.svelte），不用登入 */
  | { kind: 'help' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'note'; state: DriveOpenState; vaultId: string | null; jump: Jump | null }
  | { kind: 'new'; state: DriveOpenState; note: NewNote }
  /** Drive「新增」選單（F-OPEN-8）：先問新筆記的名稱 */
  | { kind: 'drive-new'; state: DriveOpenState; folderId: string }
  /** 只開 vault、還沒選筆記（F-OPEN-10）；state.fileId 是空字串 */
  | { kind: 'vault'; state: DriveOpenState; vaultId: string };

const ID = /^[\w-]+$/;

function jumpOf(params: URLSearchParams): Jump | null {
  const heading = params.get('h');
  const block = params.get('b');
  const lineText = params.get('l');
  const line = lineText !== null && /^\d+$/.test(lineText) ? Number(lineText) : null;
  return heading || block || line !== null ? { heading, block, line } : null;
}

export function parseRoute(pathname: string, search: string): Route {
  const params = new URLSearchParams(search);
  const userId = params.get('u') || null;
  if (pathname === '/open') {
    const create = parseDriveCreate(params.get('state'));
    if (create) {
      return { kind: 'drive-new', state: { action: 'open', fileId: '', userId: create.userId, resourceKey: null }, folderId: create.folderId };
    }
    const parsed = parseDriveState(params.get('state'));
    return parsed.ok ? { kind: 'note', state: parsed.state, vaultId: null, jump: null } : { kind: 'invalid', reason: parsed.reason };
  }
  if (pathname === '/help' || pathname === '/help/') return { kind: 'help' };
  const note = /^\/(?:v\/([^/]+)\/)?f\/([^/]+)$/.exec(pathname);
  if (note) {
    const [, vaultId, fileId] = note;
    if (!fileId || !ID.test(fileId) || (vaultId && !ID.test(vaultId))) return { kind: 'invalid', reason: t('網址中的檔案 ID 格式不正確') };
    const resourceKey = params.get('k') || null;
    return { kind: 'note', state: { action: 'open', fileId, userId, resourceKey }, vaultId: vaultId ?? null, jump: jumpOf(params) };
  }
  const vaultOnly = /^\/v\/([^/]+)\/?$/.exec(pathname);
  if (vaultOnly) {
    const [, vaultId] = vaultOnly;
    if (!vaultId || !ID.test(vaultId)) return { kind: 'invalid', reason: t('網址中的 vault ID 格式不正確') };
    return { kind: 'vault', state: { action: 'open', fileId: '', userId, resourceKey: null }, vaultId };
  }
  const create = /^\/v\/([^/]+)\/new$/.exec(pathname);
  if (create) {
    const [, vaultId] = create;
    const name = params.get('name') ?? '';
    const folderId = params.get('folder') ?? vaultId ?? '';
    if (!vaultId || !ID.test(vaultId) || !ID.test(folderId) || !name) return { kind: 'invalid', reason: t('新筆記的網址不完整') };
    return {
      kind: 'new',
      state: { action: 'open', fileId: '', userId, resourceKey: null },
      note: { vaultId, name, folderId, folderPath: params.get('path') ?? '' },
    };
  }
  return { kind: 'home' };
}

function query(values: Record<string, string | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function noteUrl(options: {
  vaultId: string | null;
  fileId: string;
  userId: string | null;
  resourceKey?: string | null;
  jump?: Jump | null;
}): string {
  const path = options.vaultId ? `/v/${options.vaultId}/f/${options.fileId}` : `/f/${options.fileId}`;
  const line = options.jump?.line;
  return path + query({ u: options.userId, k: options.resourceKey, h: options.jump?.heading, b: options.jump?.block, l: line == null ? null : String(line) });
}

export function newNoteUrl(note: NewNote, userId: string | null): string {
  return `/v/${note.vaultId}/new${query({ name: note.name, folder: note.folderId, path: note.folderPath, u: userId })}`;
}

/** 只開 vault 的網址（F-OPEN-10） */
export function vaultUrl(vaultId: string, userId: string | null): string {
  return `/v/${vaultId}${query({ u: userId })}`;
}
