/**
 * 全文搜尋（規格書 F-UI-6）：搜尋 vault 所有筆記的檔名與內容，結果顯示筆記名稱與符合的片段（關鍵字反白）。
 *
 * 語法：
 * - 一般文字：用空白分開的每個詞都要出現（不分大小寫、NFC 正規化）；中文直接找字串，不用斷詞
 * - `"完整詞組"`：整串一起找
 * - `tag:#標籤`（`#` 可省略）：有這個標籤的筆記，巢狀標籤 `#專案` 也符合 `#專案/MD-Editor`
 * - `path:資料夾`：路徑包含這段文字的筆記
 *
 * 做法：內容來自 vault 索引的本機副本，查詢時直接逐篇比對字串。中文用字串比對比 bigram 斷詞更準
 * （不會把「會議」拆錯），5,000 篇以內也能在 100ms 內完成（N-PERF-7）。完全唯讀。
 */
import { isMarkdownName, nameKey } from '../vault/filename';
import { stripMd, type VaultFile } from '../vault/resolve';
import type { NoteMeta } from './parse';

export interface SearchQuery {
  /** 要出現的詞（已正規化成小寫） */
  terms: string[];
  tags: string[];
  paths: string[];
}

export interface SearchSnippet {
  line: number;
  /** 片段文字，以及要反白的範圍（相對於 text） */
  text: string;
  marks: [number, number][];
}

export interface SearchResult {
  file: VaultFile;
  /** 檔名符合 */
  nameMatch: boolean;
  /** 內容中符合的次數 */
  count: number;
  snippets: SearchSnippet[];
}

const MAX_RESULTS = 100;
const MAX_SNIPPETS = 3;
/** 片段在關鍵字前後各保留的字數 */
const CONTEXT = 40;

/** 解析搜尋字串 */
export function parseQuery(input: string): SearchQuery {
  const query: SearchQuery = { terms: [], tags: [], paths: [] };
  const pattern = /(tag|path):("[^"]*"|\S+)|"([^"]*)"|(\S+)/gi;
  for (const match of input.matchAll(pattern)) {
    const [, key, keyValue, phrase, word] = match;
    if (key && keyValue !== undefined) {
      const value = nameKey(keyValue.replace(/^"|"$/g, '').trim());
      if (value === '') continue;
      if (key.toLowerCase() === 'tag') query.tags.push(value.replace(/^#/, ''));
      else query.paths.push(value.replace(/^\/+/, ''));
    } else {
      const term = nameKey((phrase ?? word ?? '').trim());
      if (term !== '') query.terms.push(term);
    }
  }
  return query;
}

/**
 * 正規化（NFC＋小寫）後的內容快取：同一份內容（讀進來的 Map）只正規化一次，之後每次搜尋直接用。
 * 內容重新讀取時是新的 Map，舊的快取自動被回收。
 */
const normalizedCache = new WeakMap<ReadonlyMap<string, string>, Map<string, string>>();

function normalizedOf(contents: ReadonlyMap<string, string>, id: string): string {
  let cache = normalizedCache.get(contents);
  if (!cache) {
    cache = new Map();
    normalizedCache.set(contents, cache);
  }
  let text = cache.get(id);
  if (text === undefined) {
    text = nameKey(contents.get(id) ?? '');
    cache.set(id, text);
  }
  return text;
}

export const isEmptyQuery = (query: SearchQuery) => query.terms.length === 0 && query.tags.length === 0 && query.paths.length === 0;

/** 找出 text 中所有 term 出現的位置 */
function findAll(text: string, term: string): number[] {
  const found: number[] = [];
  for (let index = text.indexOf(term); index >= 0; index = text.indexOf(term, index + term.length)) found.push(index);
  return found;
}

function hasTag(meta: NoteMeta | undefined, tag: string): boolean {
  return (meta?.tags ?? []).some((item) => {
    const key = nameKey(item);
    return key === tag || key.startsWith(`${tag}/`);
  });
}

/**
 * 搜尋：每個詞都要出現在檔名或內容中；標籤與路徑條件全部符合。
 * 排序：檔名符合的在前，接著依符合次數，再依檔名。
 */
export function searchNotes(
  query: SearchQuery,
  files: readonly VaultFile[],
  contents: ReadonlyMap<string, string>,
  metas: ReadonlyMap<string, { meta: NoteMeta }>,
): SearchResult[] {
  if (isEmptyQuery(query)) return [];
  const results: SearchResult[] = [];
  for (const file of files) {
    if (!isMarkdownName(file.name)) continue;
    const path = nameKey(file.path);
    if (!query.paths.every((part) => path.includes(part))) continue;
    if (!query.tags.every((tag) => hasTag(metas.get(file.id)?.meta, tag))) continue;
    const text = normalizedOf(contents, file.id);
    const name = nameKey(stripMd(file.name));
    let count = 0;
    let ok = true;
    for (const term of query.terms) {
      const inText = text.includes(term);
      if (!inText && !name.includes(term)) {
        ok = false;
        break;
      }
      if (inText) count += findAll(text, term).length;
    }
    if (!ok) continue;
    results.push({
      file,
      nameMatch: query.terms.length > 0 && query.terms.every((term) => name.includes(term)),
      count,
      // 片段等排序、只留前 MAX_RESULTS 筆之後才算（常見字可能符合幾千篇，只顯示 100 篇）
      snippets: [],
    });
  }
  const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });
  return results
    .sort((a, b) => Number(b.nameMatch) - Number(a.nameMatch) || b.count - a.count || collator.compare(a.file.name, b.file.name))
    .slice(0, MAX_RESULTS)
    .map((result) => ({ ...result, snippets: snippetsOf(contents.get(result.file.id) ?? '', query.terms) }));
}

/**
 * 符合的片段：每一行最多一個片段，最多 MAX_SNIPPETS 個；關鍵字前後保留一些文字，太長就截斷。
 * 反白範圍是正規化之後的位置；NFC 正規化與小寫轉換多數情況不改變長度，改變時（極少數字元）只是反白位置略有偏差。
 */
export function snippetsOf(raw: string, terms: readonly string[]): SearchSnippet[] {
  if (terms.length === 0) return [];
  const snippets: SearchSnippet[] = [];
  const lines = raw.split(/\r\n?|\n/);
  for (let line = 0; line < lines.length && snippets.length < MAX_SNIPPETS; line++) {
    const original = lines[line] ?? '';
    const normalized = nameKey(original);
    const hits = terms.flatMap((term) => findAll(normalized, term).map((at) => [at, at + term.length] as [number, number]));
    if (hits.length === 0) continue;
    hits.sort((a, b) => a[0] - b[0]);
    const first = hits[0] as [number, number];
    const start = Math.max(0, first[0] - CONTEXT);
    const end = Math.min(original.length, first[1] + CONTEXT * 2);
    const prefix = start > 0 ? '…' : '';
    const text = prefix + original.slice(start, end).trim() + (end < original.length ? '…' : '');
    const offset = prefix.length - start - (original.slice(start, end).length - original.slice(start, end).trimStart().length);
    const marks = hits
      .filter(([from, to]) => from >= start && to <= end)
      .map(([from, to]) => [from + offset, to + offset] as [number, number])
      .filter(([from, to]) => from >= 0 && to <= text.length);
    snippets.push({ line, text, marks: mergeRanges(marks) });
  }
  return snippets;
}

/** 合併重疊的反白範圍（反向連結面板也用） */
export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const merged: [number, number][] = [];
  for (const range of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

/** 把片段切成「一般文字／反白文字」交錯的段落，畫面直接用文字節點呈現（不使用 HTML 字串） */
export function segments(snippet: SearchSnippet): { text: string; mark: boolean }[] {
  const parts: { text: string; mark: boolean }[] = [];
  let pos = 0;
  for (const [from, to] of snippet.marks) {
    if (from > pos) parts.push({ text: snippet.text.slice(pos, from), mark: false });
    parts.push({ text: snippet.text.slice(from, to), mark: true });
    pos = to;
  }
  if (pos < snippet.text.length) parts.push({ text: snippet.text.slice(pos), mark: false });
  return parts;
}
