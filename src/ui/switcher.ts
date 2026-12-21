/**
 * 快速切換（Ctrl+O，規格書 F-UI-5）的排序：依檔名、路徑、別名模糊搜尋（含中文），最近開過的排前面。
 * 沒有輸入時列出最近開過的筆記，接著是其他筆記。只整理資料，不碰 Drive。
 */
import { fuzzyScore } from '../editor/wikilink-complete';
import { isMarkdownName } from '../vault/filename';
import { stripMd, type VaultFile } from '../vault/resolve';

export interface SwitcherItem {
  file: VaultFile;
  /** 用別名找到時的別名 */
  alias: string | null;
}

/** 清單項目的識別（畫面的 each key 也用這個）：用檔名找到的和用別名找到的分開，空字串的別名也不會撞在一起 */
export function switcherKey(item: SwitcherItem): string {
  return item.alias === null ? `f:${item.file.id}` : `a:${item.file.id}\n${item.alias}`;
}

const MAX_ITEMS = 50;
/** 最近開過的加分：越近開過的加越多，但不會蓋過「完全不符合」 */
const RECENT_BONUS = 200;

export function rankSwitcher(
  files: readonly VaultFile[],
  aliases: readonly { file: VaultFile; alias: string }[],
  recent: readonly string[],
  query: string,
): SwitcherItem[] {
  const notes = files.filter((file) => isMarkdownName(file.name));
  const recency = new Map(recent.map((id, index) => [id, recent.length - index]));
  if (query.trim() === '') {
    const recentNotes = recent.map((id) => notes.find((file) => file.id === id)).filter((file): file is VaultFile => !!file);
    const others = notes.filter((file) => !recency.has(file.id));
    return [...recentNotes, ...others].slice(0, MAX_ITEMS).map((file) => ({ file, alias: null }));
  }
  const bonus = (file: VaultFile) => ((recency.get(file.id) ?? 0) / Math.max(recent.length, 1)) * RECENT_BONUS;
  const scored: { item: SwitcherItem; score: number }[] = [];
  for (const file of notes) {
    const byName = fuzzyScore(query, stripMd(file.name));
    const byPath = fuzzyScore(query, stripMd(file.path));
    const score = Math.max(byName === null ? -Infinity : byName + 50, byPath ?? -Infinity);
    if (score !== -Infinity) scored.push({ item: { file, alias: null }, score: score + bonus(file) });
  }
  // 同一篇的同一個別名只算一次（舊版索引存下的別名可能有重複；清單用「檔案＋別名」當作識別）
  const seen = new Set<string>();
  for (const { file, alias } of aliases) {
    const key = switcherKey({ file, alias });
    if (seen.has(key)) continue;
    seen.add(key);
    const score = fuzzyScore(query, alias);
    if (score !== null) scored.push({ item: { file, alias }, score: score + 40 + bonus(file) });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.item.file.path.localeCompare(b.item.file.path))
    .slice(0, MAX_ITEMS)
    .map((entry) => entry.item);
}

/** 把開啟的筆記放到「最近開過」的最前面（最多記 30 篇） */
export function pushRecent(recent: readonly string[], fileId: string, limit = 30): string[] {
  return [fileId, ...recent.filter((id) => id !== fileId)].slice(0, limit);
}
