/**
 * 狀態列的字數與閱讀時間（規格書 F-UI-14）。只計算，不碰 Drive。
 */

/** 每分鐘大約讀幾個字（不含空白）：中文一般 300～500 字，取中間值；英文約 1000 個字母（200 個單字） */
export const CHARS_PER_MINUTE = 400;

/** 字數：不算空白與換行（中文一字一個、英文一個字母一個，和 Obsidian 的「字元數」相近） */
export function countChars(text: string): number {
  return [...text.replace(/\s/g, '')].length;
}

/** 預估閱讀時間（分鐘）：至少 1 分鐘；沒有內容時是 0 */
export function readingMinutes(chars: number): number {
  if (chars <= 0) return 0;
  return Math.max(1, Math.round(chars / CHARS_PER_MINUTE));
}

/** 選取範圍的字數（多個選取範圍加總；空的範圍不算） */
export function selectedChars(doc: { sliceString(from: number, to: number): string }, ranges: readonly { from: number; to: number }[]): number {
  let total = 0;
  for (const range of ranges) if (range.to > range.from) total += countChars(doc.sliceString(range.from, range.to));
  return total;
}
