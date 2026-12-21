/**
 * 存檔前的安全檢查（規格書 F-SAVE-9）。任何一項不通過都不寫入 Drive。
 */

/** 一次刪減超過這個比例的內容時，先要求使用者確認（鐵則 S-14） */
export const SHRINK_CONFIRM_RATIO = 0.8;

export type GuardResult =
  | { action: 'skip'; reason: 'unchanged' }
  /** unverifiable：Drive 沒有回傳內容雜湊，無法確認遠端有沒有被改過（不寫入，稍後重試） */
  | { action: 'block'; reason: 'not-loaded' | 'read-only' | 'remote-changed' | 'unverifiable' }
  | { action: 'confirm'; reason: 'emptied' | 'large-deletion'; removedRatio: number }
  | { action: 'write' };

export interface GuardInput {
  /** 檔案已完整下載並解碼（S-12） */
  loaded: boolean;
  /** 檔案可以編輯（S-13：不是二進位、不是無效 UTF-8、沒有換行混用；唯讀模式） */
  editable: boolean;
  /** 開檔或上次存檔時的內容 */
  baseText: string;
  /** 編輯器目前的內容 */
  text: string;
  /** 開檔或上次存檔時記錄的 md5Checksum */
  baseMd5: string | undefined;
  /** 存檔前剛向 Drive 取得的 md5Checksum（F-CONF-2） */
  remoteMd5: string | undefined;
  /** 使用者已在確認視窗按下確認 */
  confirmed?: boolean;
}

export function checkBeforeSave(input: GuardInput): GuardResult {
  if (!input.loaded) return { action: 'block', reason: 'not-loaded' };
  if (!input.editable) return { action: 'block', reason: 'read-only' };
  if (input.text === input.baseText) return { action: 'skip', reason: 'unchanged' };
  // 少了任何一邊的雜湊就無法比對：兩邊都沒有時不能當成「沒變」直接覆蓋（S-15）
  if (!input.remoteMd5 || !input.baseMd5) return { action: 'block', reason: 'unverifiable' };
  if (input.remoteMd5 !== input.baseMd5) return { action: 'block', reason: 'remote-changed' };

  if (!input.confirmed) {
    const shrink = checkShrink(input.baseText, input.text);
    if (shrink) return { action: 'confirm', ...shrink };
  }
  return { action: 'write' };
}

/** 防誤清空（S-14）：原本有內容卻要存成空白，或刪減超過 80% */
export function checkShrink(
  baseText: string,
  text: string,
): { reason: 'emptied' | 'large-deletion'; removedRatio: number } | null {
  // 原本就是空白（只有換行或空格）：清掉不算誤清空
  if (baseText.trim().length === 0) return null;
  const removedRatio = Math.max(0, (baseText.length - text.length) / baseText.length);
  if (text.trim().length === 0) return { reason: 'emptied', removedRatio: 1 };
  if (removedRatio > SHRINK_CONFIRM_RATIO) return { reason: 'large-deletion', removedRatio };
  return null;
}
