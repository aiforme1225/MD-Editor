/**
 * 建立檔案時的檔名規則（規格書 3.5 D，鐵則 S-17～S-20）：Drive 允許的檔名比 Windows、macOS、Android
 * 和 Obsidian 寬鬆，不符合規則的檔名會讓同步工具失敗或產生「(1)」副本。
 */

import { t } from '../i18n';

/** Windows 不允許的字元，以及會破壞 Obsidian 連結的字元（S-17）；要全部取代時用 g 旗標另建一份 */
export const FORBIDDEN = /[\\/:*?"<>|#^[\]]/;
/** Windows 保留名稱（不分大小寫，含副檔名也不行，例如 CON.md） */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
/** 多數檔案系統的檔名上限（位元組） */
export const MAX_NAME_BYTES = 255;

/** 是不是 Markdown 筆記（`.md`，不分大小寫） */
export const isMarkdownName = (name: string) => /\.md$/i.test(name);

/** 是不是 Windows 保留名稱 */
export const isReservedName = (name: string) => RESERVED.test(name);

export type NameProblem =
  | { kind: 'empty' }
  | { kind: 'forbidden-char'; char: string }
  | { kind: 'leading-dot' }
  | { kind: 'trailing'; char: string }
  | { kind: 'reserved' }
  | { kind: 'too-long' }
  | { kind: 'duplicate'; existing: string };

/** 檔名一律用 NFC 正規化（S-20） */
export function normalizeName(name: string): string {
  return name.normalize('NFC');
}

/** 比對檔名用：NFC＋不分大小寫（S-19：只差大小寫在 Windows、macOS 是同一個檔案） */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase();
}

/** 檢查新檔名本身（不含重複檢查）；沒有問題時回傳 null */
export function checkFileName(name: string): NameProblem | null {
  if (name.trim() === '') return { kind: 'empty' };
  const forbidden = FORBIDDEN.exec(name);
  if (forbidden) return { kind: 'forbidden-char', char: forbidden[0] };
  // 控制字元
  // eslint-disable-next-line no-control-regex
  const control = /[\u0000-\u001f\u007f]/.exec(name);
  if (control) return { kind: 'forbidden-char', char: control[0] };
  if (name.startsWith('.')) return { kind: 'leading-dot' };
  const last = name.at(-1) ?? '';
  if (last === ' ' || last === '.') return { kind: 'trailing', char: last };
  if (isReservedName(name)) return { kind: 'reserved' };
  if (new TextEncoder().encode(normalizeName(name)).length > MAX_NAME_BYTES) return { kind: 'too-long' };
  return null;
}

/** 同一個資料夾內有同名（或只差大小寫、NFC/NFD）的檔案時回傳那個檔名（S-18、S-19） */
export function findDuplicate(name: string, existing: readonly string[]): string | null {
  const key = nameKey(name);
  return existing.find((other) => nameKey(other) === key) ?? null;
}

/** 給使用者看的說明 */
export function describeProblem(problem: NameProblem): string {
  switch (problem.kind) {
    case 'empty':
      return t('檔名不能是空白');
    case 'forbidden-char':
      return t('檔名不能包含「{0}」（Windows 不允許，或會破壞 Obsidian 連結）', problem.char);
    case 'leading-dot':
      return t('檔名不能以「.」開頭（會變成隱藏檔）');
    case 'trailing':
      return t('檔名不能以{0}結尾', problem.char === ' ' ? t('空白') : t('「.」'));
    case 'reserved':
      return t('這是 Windows 保留的名稱，不能當檔名');
    case 'too-long':
      return t('檔名太長');
    case 'duplicate':
      return t('同一個資料夾已經有「{0}」（只差大小寫也不行，電腦會當成同一個檔案）', problem.existing);
  }
}
