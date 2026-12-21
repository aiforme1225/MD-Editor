/**
 * 解析一篇筆記，取出 vault 索引需要的資訊（規格書 6.4 的 meta）：連結、標題、標籤、區塊 ID、別名。
 * 在 Web Worker 裡執行（parse.worker.ts），不影響編輯畫面；沒有 Worker 的環境（測試）直接呼叫。
 *
 * - 內文用和編輯器同一套 Lezer 語法（GFM＋Obsidian 語法，markdown-syntax.ts）解析，程式碼區塊裡的 `[[...]]` 不算連結
 * - frontmatter 只用簡單的規則讀出 `aliases`、`tags` 兩個欄位，不使用 YAML 函式庫、也從不改寫（鐵則 S-7）
 * 只讀取文字，不會修改任何內容（鐵則 S-5）。
 */
import type { SyntaxNode } from '@lezer/common';
import { GFM, parser as baseParser } from '@lezer/markdown';
import { parseMarkdownPath, parseWikiLink, isExternalUrl } from '../editor/link-syntax';
import { OBSIDIAN_EXTENSIONS } from '../editor/markdown-syntax';

export interface NoteLink {
  /** 連結目標的路徑（可能省略 `.md`）；空字串代表同一篇（`[[#標題]]`） */
  path: string;
  heading: string | null;
  block: string | null;
  /** 嵌入 `![[...]]` 或 `![](...)` */
  embed: boolean;
  /** Markdown 連結 `[文字](路徑)`（解析時先從目前檔案的資料夾找，3.3 節） */
  markdown: boolean;
  /** 所在行（從 0 起算），反向連結顯示上下文用 */
  line: number;
  /** 所在行的文字（去掉前後空白，最多 CONTEXT_LIMIT 字），反向連結面板顯示用 */
  context: string;
}

export interface NoteHeading {
  level: number;
  text: string;
  line: number;
}

export interface NoteMeta {
  links: NoteLink[];
  headings: NoteHeading[];
  /** 不含 `#`；內文與 frontmatter 的 tags 都算，不重複 */
  tags: string[];
  /** 區塊 ID（`^key-point` 的 key-point） */
  blocks: string[];
  /** frontmatter 的 aliases（快速切換與 `[[` 自動完成用別名找筆記） */
  aliases: string[];
}

export const EMPTY_META: NoteMeta = { links: [], headings: [], tags: [], blocks: [], aliases: [] };

/**
 * 解析結果的格式版本：解析的內容有變（例如新增欄位）時加 1，已經存在 IndexedDB 的舊結果就會在背景重新解析一次。
 * 2：連結加上所在行的文字（context）
 */
export const PARSE_VERSION = 2;
const CONTEXT_LIMIT = 200;

const parser = baseParser.configure([GFM, ...OBSIDIAN_EXTENSIONS]);
const BLOCK_ID = /\s\^([A-Za-z0-9-]+)\s*$/;
const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'CommentBlock', 'Comment']);

export function parseNote(source: string): NoteMeta {
  const text = source.replace(/\r\n?/g, '\n');
  const front = readFrontmatter(text);
  const body = front ? text.slice(front.end) : text;
  const offset = front ? front.end : 0;
  const lineOf = lineLocator(text);
  const allLines = text.split('\n');
  const contextOf = (line: number) => (allLines[line] ?? '').trim().slice(0, CONTEXT_LIMIT);

  const links: NoteLink[] = [];
  const headings: NoteHeading[] = [];
  const tags = new Set<string>(front ? frontmatterList(front.raw, 'tags').map((tag) => tag.replace(/^#/, '')) : []);
  const codeLines = new Set<number>();

  const tree = parser.parse(body);
  tree.iterate({
    enter: (ref) => {
      const node = ref.node;
      const from = node.from + offset;
      const slice = () => body.slice(node.from, node.to);
      switch (node.name) {
        case 'WikiLink':
        case 'Embed': {
          const open = node.name === 'Embed' ? 3 : 2;
          const parts = parseWikiLink(slice().slice(open, -2));
          const line = lineOf(from);
          links.push({
            path: parts.path,
            heading: parts.heading,
            block: parts.block,
            embed: node.name === 'Embed',
            markdown: false,
            line,
            context: contextOf(line),
          });
          return false;
        }
        case 'Link':
        case 'Image': {
          const href = urlOf(node, body);
          if (href !== null && !isExternalUrl(href) && !/^[a-z][a-z0-9+.-]*:/i.test(href.trim())) {
            const target = parseMarkdownPath(href);
            const line = lineOf(from);
            links.push({ ...target, embed: node.name === 'Image', markdown: true, line, context: contextOf(line) });
          }
          return false;
        }
        case 'Tag':
          tags.add(slice().slice(1));
          return false;
        default:
          if (/^(ATX|Setext)Heading[1-6]$/.test(node.name)) {
            headings.push({ level: Number(node.name.slice(-1)), text: headingText(node.name, slice()), line: lineOf(from) });
            return undefined;
          }
          if (CODE_NODES.has(node.name)) {
            // 程式碼與註解裡的 `^id` 不是區塊 ID
            for (let line = lineOf(from); line <= lineOf(node.to + offset); line++) codeLines.add(line);
            return false;
          }
          return undefined;
      }
    },
  });

  const blocks: string[] = [];
  body.split('\n').forEach((lineText, index) => {
    const line = index + (front ? front.lines : 0);
    if (codeLines.has(line)) return;
    const match = BLOCK_ID.exec(lineText);
    if (match?.[1]) blocks.push(match[1]);
  });

  return {
    links,
    headings,
    tags: [...tags].filter((tag) => tag !== ''),
    blocks,
    // aliases 與 alias 可能寫了同一個別名：去掉重複（快速切換的清單一個別名只列一次）
    aliases: front ? [...new Set([...frontmatterList(front.raw, 'aliases'), ...frontmatterList(front.raw, 'alias')])] : [],
  };
}

/** `[文字](網址 "標題")` 裡的網址 */
function urlOf(node: SyntaxNode, text: string): string | null {
  const url = node.getChild('URL');
  return url ? text.slice(url.from, url.to) : null;
}

/** 標題的文字：去掉 `#` 記號（ATX）或底線那一行（Setext），和 anchors.ts 的比對方式一致 */
function headingText(name: string, raw: string): string {
  if (name.startsWith('Setext')) return (raw.split('\n')[0] ?? '').trim();
  return raw.replace(/^\s{0,3}#{1,6}\s*/, '').replace(/\s+#+\s*$/, '').trim();
}

/** 位置 → 行號（從 0 起算），用二分搜尋 */
function lineLocator(text: string): (pos: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (pos) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] ?? 0) <= pos) low = mid;
      else high = mid - 1;
    }
    return low;
  };
}

/**
 * 檔案開頭的 frontmatter（第一行是 `---`，到下一個 `---` 或 `...` 為止）。
 * 回傳 frontmatter 的原文、內文的起點與 frontmatter 占的行數；沒有 frontmatter 時回傳 null。
 */
export function readFrontmatter(text: string): { raw: string; end: number; lines: number } | null {
  if (!/^---[ \t]*\n/.test(text)) return null;
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    if (/^(---|\.\.\.)[ \t]*$/.test(lines[i] ?? '')) {
      const end = lines.slice(0, i + 1).join('\n').length + 1;
      return { raw: lines.slice(1, i).join('\n'), end: Math.min(end, text.length), lines: i + 1 };
    }
  }
  return null;
}

/**
 * 從 frontmatter 讀出一個欄位的清單值，只處理 Obsidian 常見的三種寫法：
 * `key: 值`、`key: [甲, "乙"]`、`key:` 下面接 `  - 甲`。逗號分隔的字串（`tags: a, b`）也拆開。
 * 讀不懂的寫法回傳空清單（只影響別名搜尋，不會影響筆記內容）。
 */
export function frontmatterList(raw: string, key: string): string[] {
  const lines = raw.split('\n');
  const pattern = new RegExp(`^${key}\\s*:(.*)$`, 'i');
  for (let i = 0; i < lines.length; i++) {
    const match = pattern.exec(lines[i] ?? '');
    if (!match) continue;
    const value = stripComment(match[1] ?? '').trim();
    if (value.startsWith('[')) return splitItems(value.replace(/^\[|\]$/g, ''));
    if (value !== '') return splitItems(value);
    const items: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const item = /^\s*-\s*(.*)$/.exec(lines[j] ?? '');
      if (!item) {
        if ((lines[j] ?? '').trim() === '') continue;
        break;
      }
      const text = unquote(stripComment(item[1] ?? '').trim());
      if (text !== '') items.push(text);
    }
    return items;
  }
  return [];
}

/** 去掉 YAML 的行內註解（`#` 前面要有空白，才不會把 `#標籤` 當成註解） */
function stripComment(value: string): string {
  const index = value.search(/\s#/);
  return index < 0 ? value : value.slice(0, index);
}

function splitItems(value: string): string[] {
  return value
    .split(',')
    .map((item) => unquote(item.trim()))
    .filter((item) => item !== '');
}

function unquote(value: string): string {
  return /^(['"]).*\1$/.test(value) ? value.slice(1, -1) : value;
}
