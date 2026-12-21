/**
 * 反向連結（規格書 F-LINK-9、F-UI-9）：哪些筆記連到目前這篇。
 * - 已連結的提及：其他筆記的 `[[連結]]`、嵌入、Markdown 連結，用和 Obsidian 相同的規則（3.3 節）解析後指向這篇
 * - 未連結的提及：其他筆記的文字裡出現這篇的檔名或別名，但那一行沒有連到這篇。只列出，不提供一鍵轉成連結
 *   （會修改其他筆記，第 10 章已捨棄）
 * 資料來自 vault 索引（meta 與 contents），在記憶體中即時算出（規格書 6.4），完全唯讀。
 */
import { parseMarkdownPath, parseWikiLink } from '../editor/link-syntax';
import { isMarkdownName, nameKey } from '../vault/filename';
import { type LinkIndex, stripMd, type VaultFile } from '../vault/resolve';
import type { NoteMeta } from './parse';
import { mergeRanges } from './search';

export interface Mention {
  /** 所在行（從 0 起算），點擊後跳到這一行 */
  line: number;
  context: string;
  /** context 裡要反白的範圍（比照 Obsidian：已連結的反白整個連結，未連結的反白提到的名稱） */
  marks: [number, number][];
}

/** 一行裡的雙向連結（含嵌入）與 Markdown 連結；`markdown` 決定解析規則（3.3 節） */
const LINK_IN_LINE = /!?\[\[([^\]]*)\]\]|!?\[[^\]]*\]\(([^)]*)\)/g;

/** 一行裡的所有連結：位置、是不是 Markdown 連結、連結的路徑 */
function linksIn(line: string): { from: number; to: number; path: string; markdown: boolean }[] {
  return [...line.matchAll(LINK_IN_LINE)].map((match) => {
    const markdown = match[1] === undefined;
    const path = markdown ? parseMarkdownPath(match[2] ?? '').path : parseWikiLink(match[1] ?? '').path;
    return { from: match.index, to: match.index + match[0].length, path, markdown };
  });
}

/** 已連結的提及：反白這一行裡連到目標的連結（例如整個 `[[反向連結目標|看這篇]]`） */
function linkMarks(context: string, sourcePath: string, target: VaultFile, index: LinkIndex): [number, number][] {
  return linksIn(context)
    .filter((link) => link.path !== '' && index.resolve(link.path, sourcePath, link.markdown).file?.id === target.id)
    .map((link): [number, number] => [link.from, link.to]);
}

export interface MentionGroup {
  file: VaultFile;
  mentions: Mention[];
}

const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });
/** 未連結的提及最多列出幾筆（大型 vault 裡常見的字可能有上千筆） */
const MAX_UNLINKED = 100;

/** 依檔名排序 */
const byName = (a: MentionGroup, b: MentionGroup) => collator.compare(a.file.name, b.file.name);

/** 已連結的提及：每篇來源筆記一組，同一行的多個連結只算一次 */
export function linkedMentions(
  target: VaultFile,
  files: readonly VaultFile[],
  metas: ReadonlyMap<string, { meta: NoteMeta }>,
  index: LinkIndex,
): MentionGroup[] {
  const byId = new Map(files.map((file) => [file.id, file]));
  const groups: MentionGroup[] = [];
  for (const [id, { meta }] of metas) {
    const source = byId.get(id);
    if (!source || id === target.id) continue;
    const seen = new Set<number>();
    const mentions: Mention[] = [];
    for (const link of meta.links) {
      if (link.path === '' || seen.has(link.line)) continue;
      if (index.resolve(link.path, source.path, link.markdown).file?.id !== target.id) continue;
      seen.add(link.line);
      const context = link.context ?? '';
      mentions.push({ line: link.line, context, marks: linkMarks(context, source.path, target, index) });
    }
    if (mentions.length > 0) groups.push({ file: source, mentions });
  }
  return groups.sort(byName);
}

/** 已連結的提及所在的行（未連結的提及要排除這些行） */
export function linkedLines(groups: readonly MentionGroup[]): Map<string, Set<number>> {
  return new Map(groups.map((group) => [group.file.id, new Set(group.mentions.map((mention) => mention.line))]));
}

/**
 * 比對用的樣式：英數字的名稱要整個詞符合（`Note` 不會符合 `Notebook`），中文直接找字串。
 * 一律不分大小寫、NFC 正規化。
 */
function matcher(term: string): (line: string) => boolean {
  const key = nameKey(term);
  if (/^[\w\s.-]+$/.test(key)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'u');
    return (line) => pattern.test(line);
  }
  return (line) => line.includes(key);
}

/**
 * 未連結的提及：反白這一行裡出現的名稱或別名（不分大小寫；英數字要整個詞符合；連結裡的字不算）。
 * 大小寫轉換後長度改變的特殊字元（極少見）就不反白，以免範圍對錯位置。
 */
function termMarks(context: string, terms: readonly string[]): [number, number][] {
  const lower = context.toLowerCase();
  if (lower.length !== context.length) return [];
  const links = linksIn(context);
  const marks: [number, number][] = [];
  for (const term of terms) {
    const key = term.normalize('NFC').toLowerCase();
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = /^[\w\s.-]+$/.test(key)
      ? new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu')
      : new RegExp(escaped, 'gu');
    for (const match of lower.matchAll(pattern)) {
      const from = match.index;
      const to = from + match[0].length;
      if (!links.some((link) => from < link.to && to > link.from)) marks.push([from, to]);
    }
  }
  return mergeRanges(marks);
}

/** 去掉一行裡的連結（`[[...]]`、`[文字](網址)`）：連結裡的字不算「未連結的提及」 */
const withoutLinks = (line: string) => line.replace(/!?\[\[[^\]]*\]\]/g, ' ').replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ');

/**
 * 未連結的提及：其他筆記中出現這篇的檔名或別名、但那一行沒有連到這篇。
 * 太短的名稱（一個英數字元）不找，避免整個 vault 都符合。
 */
export function unlinkedMentions(
  target: VaultFile,
  aliases: readonly string[],
  files: readonly VaultFile[],
  contents: ReadonlyMap<string, string>,
  linked: ReadonlyMap<string, ReadonlySet<number>>,
): MentionGroup[] {
  const terms = [stripMd(target.name), ...aliases].map((term) => term.trim()).filter((term) => term !== '' && !/^[\w]$/.test(term));
  if (terms.length === 0) return [];
  const tests = terms.map(matcher);
  const groups: MentionGroup[] = [];
  let total = 0;
  for (const file of files) {
    if (file.id === target.id || !isMarkdownName(file.name)) continue;
    const text = contents.get(file.id);
    if (!text) continue;
    const skip = linked.get(file.id);
    const mentions: Mention[] = [];
    text.split(/\r\n?|\n/).forEach((line, index) => {
      if (total >= MAX_UNLINKED || skip?.has(index)) return;
      const plain = nameKey(withoutLinks(line));
      if (!tests.some((test) => test(plain))) return;
      const context = line.trim().slice(0, 200);
      mentions.push({ line: index, context, marks: termMarks(context, terms) });
      total++;
    });
    if (mentions.length > 0) groups.push({ file, mentions });
    if (total >= MAX_UNLINKED) break;
  }
  return groups.sort(byName);
}
