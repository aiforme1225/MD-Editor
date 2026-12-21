/**
 * 解析 Google Drive「開啟工具」導向 Open URL 時帶的 `state` 參數（規格書 F-OPEN-2）。
 * 格式是 URL 編碼的 JSON，例如：
 * {"ids":["<fileId>"],"action":"open","userId":"<userId>","resourceKeys":{"<fileId>":"<key>"}}
 */

import { t } from '../i18n';

export interface DriveOpenState {
  action: 'open';
  fileId: string;
  /** Drive 使用者 ID，作為登入時的帳號提示（F-OPEN-3） */
  userId: string | null;
  /** 檔案的 resource key，呼叫 API 時要帶在標頭（F-OPEN-4） */
  resourceKey: string | null;
}

/** Drive 檔案與資料夾 ID 的格式 */
const DRIVE_ID = /^[\w-]+$/;

export type ParseResult ={ ok: true; state: DriveOpenState } | { ok: false; reason: string };

export function parseDriveState(raw: string | null): ParseResult {
  if (!raw) {
    return { ok: false, reason: t('網址沒有 state 參數') };
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: t('state 參數不是有效的 JSON') };
  }
  if (!isRecord(data)) {
    return { ok: false, reason: t('state 參數格式不正確') };
  }

  if (data.action !== 'open') {
    // action=create（Drive「新增」選單）由 parseDriveCreate 處理
    return { ok: false, reason: t('不支援的動作：{0}', String(data.action)) };
  }

  const ids = data.ids;
  if (!Array.isArray(ids) || ids.length === 0 || typeof ids[0] !== 'string' || ids[0] === '') {
    return { ok: false, reason: t('state 參數沒有檔案 ID') };
  }
  if (ids.length > 1) {
    return { ok: false, reason: t('一次只能開啟一個檔案') };
  }
  const fileId = ids[0];
  // Drive 的檔案 ID 只有英數字、`-`、`_`（和 /f/ 網址、parseDriveCreate 的檢查一致）；其他字元會被拼進網址
  if (!DRIVE_ID.test(fileId)) {
    return { ok: false, reason: t('state 參數的檔案 ID 格式不正確') };
  }

  const userId = typeof data.userId === 'string' && data.userId !== '' ? data.userId : null;
  const keys = isRecord(data.resourceKeys) ? data.resourceKeys : {};
  const key = keys[fileId];
  const resourceKey = typeof key === 'string' && key !== '' ? key : null;

  return { ok: true, state: { action: 'open', fileId, userId, resourceKey } };
}

/**
 * Drive「新增」選單 → MD-Editor（規格書 F-OPEN-8）：state 是 {"action":"create","folderId":"…","userId":"…"}。
 * 不是建立的請求、或缺少資料夾時回傳 null。
 */
export function parseDriveCreate(raw: string | null): { folderId: string; userId: string | null } | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.action !== 'create' || typeof data.folderId !== 'string' || !DRIVE_ID.test(data.folderId)) return null;
  return { folderId: data.folderId, userId: typeof data.userId === 'string' && data.userId !== '' ? data.userId : null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 組出重新開啟這個檔案的網址（和 Drive「開啟工具」導向的格式相同），例如首頁的未上傳草稿清單 */
export function openUrl(state: Omit<DriveOpenState, 'action'>): string {
  const data: Record<string, unknown> = { ids: [state.fileId], action: 'open' };
  if (state.userId) data.userId = state.userId;
  if (state.resourceKey) data.resourceKeys = { [state.fileId]: state.resourceKey };
  return `/open?${new URLSearchParams({ state: JSON.stringify(data) }).toString()}`;
}
