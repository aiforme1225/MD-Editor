/**
 * 使用說明頁（/help）的資料：把 repo 根目錄的 `使用說明書.md` 解析成簡單的區塊樹，由 Help.svelte 顯示。
 * - 說明書只維護一份（同一個檔案在 GitHub 上也能看），App 建置時用 `?raw` 打包進來，不另外抄一份
 * - 用編輯器同一套 Lezer 解析器（GFM），不另外加 Markdown 套件；只支援說明書用到的語法：
 *   標題、段落、清單、引用（含 GitHub 的 `> [!note]` 提示框）、程式碼區塊、表格、分隔線、粗斜體、行內程式碼、連結
 * - 產生的是純資料（不是 HTML 字串），Svelte 逐一建立元素，不經過 innerHTML
 * - 標題的 id 和 GitHub 的錨點規則相同，說明書裡的 `[第一次使用](#3-第一次使用)` 兩邊都能跳
 * 不碰 Drive。
 */
import { t } from '../i18n';
import { GFM, parser as baseParser } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  /** external：站外連結（另開分頁）；否則是說明書內的 `#錨點` */
  | { t: 'link'; href: string; external: boolean; c: Inline[] };

export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export type Block =
  /** toc：「目錄」標題本身（寬螢幕和清單一起藏起來） */
  | { t: 'heading'; level: number; id: string; c: Inline[]; toc: boolean }
  | { t: 'p'; c: Inline[] }
  /** toc：說明書開頭的「目錄」清單（寬螢幕改用側邊目錄，這份就藏起來） */
  | { t: 'list'; ordered: boolean; start: number; items: Block[][]; toc: boolean }
  | { t: 'quote'; callout: CalloutKind | null; c: Block[] }
  | { t: 'code'; text: string }
  | { t: 'hr' }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] };

export interface HelpDoc {
  blocks: Block[];
  /** 第二層標題（章），給側邊目錄用；不含「目錄」本身 */
  chapters: { id: string; text: string }[];
}

/** 提示框的標題（GitHub alert 的五種類型） */
export const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: t('說明'),
  tip: t('小提示'),
  important: t('重要'),
  warning: t('注意'),
  caution: t('小心'),
};

/** 「目錄」標題的文字（四種語言的說明書）：它後面的清單標成 toc */
const TOC_HEADINGS = new Set(['目錄', 'Contents', '目次', '목차']);

const parser = baseParser.configure([GFM]);

/** 標記類節點（`**`、`#`、`>`、`|` 等）：不顯示 */
const MARKS = new Set([
  'EmphasisMark',
  'HeaderMark',
  'LinkMark',
  'CodeMark',
  'QuoteMark',
  'ListMark',
  'TableDelimiter',
  'StrikethroughMark',
]);

/** GitHub 的標題錨點：轉小寫、去掉標點（保留文字、數字、`-`、`_`、空白），空白換成 `-` */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

/** 行內內容的純文字（算錨點、側邊目錄用） */
export function plainText(inlines: Inline[]): string {
  return inlines.map((node) => ('v' in node ? node.v : plainText(node.c))).join('');
}

/** 文字段落中的換行（軟換行）：換成空白；引用與清單接續行開頭的 `>` 與縮排一併去掉 */
function softText(text: string): string {
  return text.replace(/\n[ \t]*(?:>[ \t]?)*/g, ' ');
}

/** 把相鄰的文字節點合併（去掉標記後常會切成好幾段） */
function pushText(out: Inline[], value: string) {
  if (!value) return;
  const last = out[out.length - 1];
  if (last?.t === 'text') last.v += value;
  else out.push({ t: 'text', v: value });
}

export function parseHelpDoc(source: string): HelpDoc {
  const tree = parser.parse(source);
  const slice = (from: number, to: number) => source.slice(from, to);

  /** 一個節點的行內內容，從 from 開始（提示框要跳過開頭的 `[!note]`）；inTable：表格裡的 `\|` 是跳脫的直線 */
  function inlines(node: SyntaxNode, from = node.from, to = node.to, inTable = false): Inline[] {
    const out: Inline[] = [];
    let pos = from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.to <= from) continue;
      // 範圍之後的節點不算（連結文字之後的網址、標題）
      if (child.from >= to) break;
      if (child.from > pos) pushText(out, softText(slice(pos, child.from)));
      pos = Math.max(pos, child.to);
      if (MARKS.has(child.name)) continue;
      switch (child.name) {
        case 'Escape':
          pushText(out, slice(child.from + 1, child.to));
          break;
        case 'InlineCode': {
          // 去掉前後的反引號（數量不一定是 1）與 CommonMark 規定的一個空白
          let code = slice(child.from, child.to).replace(/^(`+)([\s\S]*?)\1$/, '$2');
          if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1);
          if (inTable) code = code.replace(/\\\|/g, '|');
          out.push({ t: 'code', v: code.replace(/\n/g, ' ') });
          break;
        }
        case 'StrongEmphasis':
          out.push({ t: 'strong', c: inlines(child, child.from, child.to, inTable) });
          break;
        case 'Emphasis':
          out.push({ t: 'em', c: inlines(child, child.from, child.to, inTable) });
          break;
        case 'Strikethrough':
          out.push({ t: 'del', c: inlines(child, child.from, child.to, inTable) });
          break;
        case 'Link': {
          const url = child.getChild('URL');
          // 沒有網址的 `[文字]`（Lezer 當成參考式連結，例如提示框的 `[!note]`）：照原文
          if (!url) {
            pushText(out, slice(child.from, child.to));
            break;
          }
          const href = slice(url.from, url.to);
          // 連結文字在第一個 `[` 與 `]` 之間（URL 與標題不算）
          const marks = child.getChildren('LinkMark');
          const textFrom = marks[0]?.to ?? child.from;
          const textTo = marks[1]?.from ?? child.to;
          const label = inlines(child, textFrom, textTo, inTable);
          // 指向 repo 其他檔案的相對連結（例如各語言的說明書）：在 GitHub 上才打得開，這裡只顯示文字
          if (!href.startsWith('#') && !/^https?:/.test(href)) out.push(...label);
          else out.push({ t: 'link', href, external: !href.startsWith('#'), c: label });
          break;
        }
        case 'URL': {
          // GFM 的自動連結（直接寫網址）
          const href = slice(child.from, child.to);
          out.push({ t: 'link', href, external: true, c: [{ t: 'text', v: href }] });
          break;
        }
        default:
          // 其他行內語法（HTML、圖片等，說明書沒用到）照原文顯示
          pushText(out, slice(child.from, child.to));
      }
    }
    if (to > pos) pushText(out, softText(slice(pos, to)));
    // 段落結尾的空白與換行不顯示
    const last = out[out.length - 1];
    if (last?.t === 'text') last.v = last.v.replace(/\s+$/, '');
    return out.filter((node) => node.t !== 'text' || node.v);
  }

  /** 表格的一列：每個 TableCell 一格（空白的格子沒有 TableCell，用 TableDelimiter 之間的位置補） */
  function tableRow(row: SyntaxNode): Inline[][] {
    const cells: Inline[][] = [];
    for (let child = row.firstChild; child; child = child.nextSibling) {
      if (child.name === 'TableCell') cells.push(inlines(child, child.from, child.to, true));
    }
    return cells;
  }

  let lastHeading = '';

  function blocks(parent: SyntaxNode): Block[] {
    const out: Block[] = [];
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(node.name);
      if (heading) {
        const c = inlines(node);
        const text = plainText(c).trim();
        lastHeading = text;
        out.push({ t: 'heading', level: Number(heading[1]), id: slugify(text), c, toc: TOC_HEADINGS.has(text) });
        continue;
      }
      switch (node.name) {
        case 'Paragraph':
          out.push({ t: 'p', c: inlines(node) });
          break;
        case 'BulletList':
        case 'OrderedList': {
          const ordered = node.name === 'OrderedList';
          const firstMark = node.firstChild?.getChild('ListMark');
          const start = ordered && firstMark ? parseInt(slice(firstMark.from, firstMark.to), 10) || 1 : 1;
          const toc = TOC_HEADINGS.has(lastHeading);
          const items = node.getChildren('ListItem').map((item) => blocks(item));
          out.push({ t: 'list', ordered, start, items, toc });
          break;
        }
        case 'Blockquote': {
          const c = blocks(node);
          // GitHub 提示框：第一段開頭是 `[!note]` 這類標記（獨立一行）
          const first = c[0];
          const marker = first?.t === 'p' && first.c[0]?.t === 'text' ? /^\[!(\w+)\]\s*/.exec(first.c[0].v) : null;
          const kind = marker?.[1]?.toLowerCase();
          if (first?.t === 'p' && marker && kind && kind in CALLOUT_LABELS) {
            const head = first.c[0] as { t: 'text'; v: string };
            head.v = head.v.slice(marker[0].length);
            if (!head.v) first.c.shift();
            if (first.c.length === 0) c.shift();
            out.push({ t: 'quote', callout: kind as CalloutKind, c });
          } else {
            out.push({ t: 'quote', callout: null, c });
          }
          break;
        }
        case 'FencedCode': {
          // 內容：開頭那行（```語言）之後，到結尾的 ``` 之前
          const text = slice(node.from, node.to);
          const body = text.slice(text.indexOf('\n') + 1).replace(/\n?[ \t]*`{3,}[ \t]*$/, '');
          out.push({ t: 'code', text: body });
          break;
        }
        case 'CodeBlock':
          out.push({ t: 'code', text: slice(node.from, node.to).replace(/^ {4}/gm, '') });
          break;
        case 'HorizontalRule':
          out.push({ t: 'hr' });
          break;
        case 'Table': {
          const header = node.getChild('TableHeader');
          const head = header ? tableRow(header) : [];
          const rows = node.getChildren('TableRow').map((row) => {
            const cells = tableRow(row);
            // 每一列的格數對齊表頭（GFM：多的捨棄、少的補空白）
            while (cells.length < head.length) cells.push([]);
            return cells.slice(0, Math.max(head.length, 1));
          });
          out.push({ t: 'table', head, rows });
          break;
        }
        default:
          // 其他區塊（HTML、連結定義等，說明書沒用到）略過
          break;
      }
    }
    return out;
  }

  const result = blocks(tree.topNode);
  const chapters = result
    .filter((block): block is Extract<Block, { t: 'heading' }> => block.t === 'heading' && block.level === 2)
    .map((block) => ({ id: block.id, text: plainText(block.c).trim() }))
    .filter((chapter) => !TOC_HEADINGS.has(chapter.text));
  return { blocks: result, chapters };
}
