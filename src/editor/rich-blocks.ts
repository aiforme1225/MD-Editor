/**
 * 即時預覽中需要另外畫出來的語法（規格書 F-SYN-8、F-SYN-9、F-SYN-10、F-SYN-12、F-SYN-13）：
 * - 數學公式（KaTeX）：行內 `$E=mc^2$`、區塊 `$$...$$`
 * - Mermaid 圖表：` ```mermaid ` 程式碼區塊（securityLevel: strict，輸出再經過 DOMPurify 過濾，N-SEC-5）
 * - 註腳：`[^1]` 顯示成上標、`[^1]: 內容` 的標記淡化
 * - 區塊 ID：行尾的 `^id` 淡化（可被 `[[筆記#^id]]` 引用）
 * - 內嵌 HTML：`<mark>`、`<u>`、`<sub>`、`<sup>`、`<kbd>`、`<b>`、`<i>`、`<s>` 等成對的簡單標籤畫出樣式、隱藏標籤；
 *   `<br>` 顯示成換行。其他 HTML 照原文顯示（不執行任何 HTML）
 * KaTeX、Mermaid 都是需要時才載入（N-PERF-4），不影響主程式大小。游標所在的地方顯示原文。只顯示，從不改寫原文。
 *
 * 區塊公式與 Mermaid 會取代好幾行，CodeMirror 規定這種裝飾要由 StateField 提供，所以整份文件一起計算。
 */
import { t } from '../i18n';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { type EditorState, type Range, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';

/** 需要時才載入的函式庫（每個分頁只載入一次） */
let katexModule: Promise<typeof import('katex')> | null = null;
let mermaidModule: Promise<typeof import('mermaid')['default']> | null = null;
let purifyModule: Promise<typeof import('dompurify')['default']> | null = null;

function loadKatex() {
  katexModule ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([module]) => module);
  return katexModule;
}

function loadMermaid() {
  mermaidModule ??= import('mermaid').then((module) => {
    const mermaid = module.default;
    // strict：不執行圖表中的 HTML 與點擊事件（N-SEC-5）
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default' });
    return mermaid;
  });
  return mermaidModule;
}

function loadPurify() {
  purifyModule ??= import('dompurify').then((module) => module.default);
  return purifyModule;
}

class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super();
  }

  override eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.display === this.display;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement(this.display ? 'div' : 'span');
    box.className = this.display ? 'cm-math cm-math-block' : 'cm-math';
    box.textContent = this.display ? `$$${this.tex}$$` : `$${this.tex}$`;
    loadKatex()
      .then((katex) => {
        // trust: false（預設）：不允許 \href、\includegraphics 等會連到外部或執行的指令
        katex.render(this.tex, box, { displayMode: this.display, throwOnError: false, trust: false, strict: 'ignore' });
        view.requestMeasure();
      })
      .catch(() => box.classList.add('cm-math-error'));
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

let mermaidCounter = 0;

class MermaidWidget extends WidgetType {
  constructor(readonly code: string) {
    super();
  }

  override eq(other: MermaidWidget): boolean {
    return other.code === this.code;
  }

  override get estimatedHeight(): number {
    return 200;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-mermaid';
    box.textContent = t('正在畫出圖表…');
    Promise.all([loadMermaid(), loadPurify()])
      .then(async ([mermaid, purify]) => {
        const { svg } = await mermaid.render(`md-editor-mermaid-${++mermaidCounter}`, this.code);
        // 再過濾一次（N-SEC-5）：只留下 SVG，不留任何腳本或事件
        const clean = purify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, RETURN_DOM_FRAGMENT: true });
        // 過濾後可能什麼都不剩（回傳 null）：當成畫不出來，不要留下空白
        if (!clean) throw new Error(t('過濾後沒有內容'));
        box.textContent = '';
        box.append(clean);
        view.requestMeasure();
      })
      .catch((error: unknown) => {
        box.textContent = t('圖表語法有誤，無法畫出：{0}', error instanceof Error ? error.message.split('\n')[0] : '');
        box.classList.add('cm-mermaid-error');
        view.requestMeasure();
      });
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class LineBreakWidget extends WidgetType {
  toDOM(): HTMLElement {
    return document.createElement('br');
  }
}

const footnoteRef = Decoration.mark({ class: 'cm-footnote-ref' });
const faint = Decoration.mark({ class: 'cm-faint-mark' });
const hide = Decoration.replace({});
const SIMPLE_TAGS = ['mark', 'u', 'ins', 'sub', 'sup', 'kbd', 'small', 'b', 'strong', 'i', 'em', 's', 'del'] as const;
const htmlMarks = Object.fromEntries(SIMPLE_TAGS.map((tag) => [tag, Decoration.mark({ class: `cm-html-${tag}` })]));

/** 程式碼與註解的範圍：裡面的 `$`、`[^1]`、HTML 都不處理 */
function codeRanges(state: EditorState): [number, number][] {
  const ranges: [number, number][] = [];
  (ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)).iterate({
    enter: (node) => {
      if (['FencedCode', 'CodeBlock', 'InlineCode', 'Comment', 'CommentBlock', 'HTMLBlock'].includes(node.name)) {
        ranges.push([node.from, node.to]);
        return false;
      }
      return undefined;
    },
  });
  return ranges;
}

/**
 * 從文件內容找出的候選（和游標位置無關）：只在文件或語法樹改變時重新掃描。
 * 移動游標時只用這份清單重新決定「哪些顯示原文、哪些畫出來」，不用每次都掃整份文件（長筆記打字、移動游標才不會卡）。
 */
interface RichCandidates {
  mermaid: { from: number; to: number; source: string }[];
  /** 區塊公式（含空白的，用來排除裡面的行內公式等） */
  blocks: { from: number; to: number; tex: string; display: boolean }[];
  inline: { from: number; to: number; tex: string }[];
  footnotes: { from: number; to: number; definition: boolean }[];
  blockIds: { from: number; to: number }[];
  html: { from: number; to: number; tag: string; openEnd: number; closeStart: number }[];
  breaks: { from: number; to: number }[];
}

export function findRichCandidates(state: EditorState): RichCandidates {
  const text = state.doc.toString();
  const code = codeRanges(state);
  const inCode = (from: number, to: number) => code.some(([a, b]) => from < b && to > a);
  const found: RichCandidates = { mermaid: [], blocks: [], inline: [], footnotes: [], blockIds: [], html: [], breaks: [] };

  // Mermaid 圖表
  (ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)).iterate({
    enter: (node) => {
      if (node.name !== 'FencedCode') return node.name === 'Document' ? undefined : false;
      const info = node.node.getChild('CodeInfo');
      if (!info || state.sliceDoc(info.from, info.to).trim().toLowerCase() !== 'mermaid') return false;
      const codeText = node.node.getChild('CodeText');
      const source = codeText ? state.sliceDoc(codeText.from, codeText.to) : '';
      if (source.trim() !== '') found.mermaid.push({ from: node.from, to: node.to, source });
      return false;
    },
  });

  // 區塊公式 $$...$$（可以跨行）
  for (const match of text.matchAll(/\$\$([\s\S]+?)\$\$/g)) {
    const from = match.index;
    const to = from + match[0].length;
    if (inCode(from, to)) continue;
    // 自成一段（$$ 在行首、結尾在行尾）的才當成區塊顯示，否則當成行內
    const display = state.doc.lineAt(from).from === from && state.doc.lineAt(to).to === to;
    found.blocks.push({ from, to, tex: (match[1] ?? '').trim(), display });
  }
  const inBlock = (from: number, to: number) => found.blocks.some((block) => from < block.to && to > block.from);

  // 行內公式 $...$：$ 後面、結尾的 $ 前面不能是空白，不能是 $$，前面不能是反斜線
  for (const match of text.matchAll(/(?<![\\$\w])\$(?![\s$])([^$\n]*?[^\s\\$])\$(?![$\d])/g)) {
    const from = match.index;
    const to = from + match[0].length;
    if (inCode(from, to) || inBlock(from, to)) continue;
    found.inline.push({ from, to, tex: match[1] ?? '' });
  }

  // 註腳 [^1]：參照顯示成上標，定義 [^1]: 的標記淡化
  for (const match of text.matchAll(/\[\^([^\]\s]+)\](:)?/g)) {
    const from = match.index;
    const to = from + match[0].length;
    if (inCode(from, to) || inBlock(from, to)) continue;
    found.footnotes.push({ from, to, definition: match[2] === ':' && state.doc.lineAt(from).from === from });
  }

  // 區塊 ID：行尾的 ^id
  for (const match of text.matchAll(/[ \t]\^([A-Za-z0-9-]+)[ \t]*$/gm)) {
    const from = match.index + 1;
    const to = from + 1 + (match[1]?.length ?? 0);
    if (!inCode(from, to)) found.blockIds.push({ from, to });
  }

  // 內嵌 HTML：同一行成對的簡單標籤
  for (const match of text.matchAll(/<(mark|u|ins|sub|sup|kbd|small|b|strong|i|em|s|del)>([^<\n]+)<\/\1>/gi)) {
    const from = match.index;
    const to = from + match[0].length;
    if (inCode(from, to) || inBlock(from, to)) continue;
    const tag = (match[1] ?? '').toLowerCase();
    found.html.push({ from, to, tag, openEnd: from + tag.length + 2, closeStart: to - tag.length - 3 });
  }
  for (const match of text.matchAll(/<br\s*\/?>/gi)) {
    const from = match.index;
    const to = from + match[0].length;
    if (!inCode(from, to)) found.breaks.push({ from, to });
  }
  return found;
}

/** 依目前的選取範圍，把候選變成裝飾：游標碰到的顯示原文 */
function decorate(state: EditorState, found: RichCandidates): DecorationSet {
  /** 選取範圍碰到這段：顯示原文 */
  const touches = (from: number, to: number) => state.selection.ranges.some((range) => range.from <= to && range.to >= from);
  const activeLines = new Set(state.selection.ranges.map((range) => state.doc.lineAt(range.head).number));
  const activeLine = (pos: number) => activeLines.has(state.doc.lineAt(pos).number);
  const decorations: Range<Decoration>[] = [];
  for (const item of found.mermaid) {
    if (!touches(item.from, item.to)) decorations.push(Decoration.replace({ widget: new MermaidWidget(item.source), block: true }).range(item.from, item.to));
  }
  for (const block of found.blocks) {
    if (block.tex === '' || touches(block.from, block.to)) continue;
    decorations.push(Decoration.replace({ widget: new MathWidget(block.tex, block.display), block: block.display }).range(block.from, block.to));
  }
  for (const item of found.inline) {
    if (!touches(item.from, item.to)) decorations.push(Decoration.replace({ widget: new MathWidget(item.tex, false) }).range(item.from, item.to));
  }
  for (const item of found.footnotes) decorations.push((item.definition ? faint : footnoteRef).range(item.from, item.to));
  for (const item of found.blockIds) if (!activeLine(item.from)) decorations.push(faint.range(item.from, item.to));
  for (const item of found.html) {
    const mark = htmlMarks[item.tag];
    if (mark) decorations.push(mark.range(item.openEnd, item.closeStart));
    if (!activeLine(item.from)) decorations.push(hide.range(item.from, item.openEnd), hide.range(item.closeStart, item.to));
  }
  for (const item of found.breaks) {
    if (!activeLine(item.from)) decorations.push(Decoration.replace({ widget: new LineBreakWidget() }).range(item.from, item.to));
  }
  return Decoration.set(decorations, true);
}

export function computeRichBlocks(state: EditorState): DecorationSet {
  return decorate(state, findRichCandidates(state));
}

export const richBlocks = StateField.define<{ found: RichCandidates; decorations: DecorationSet }>({
  create: (state) => {
    const found = findRichCandidates(state);
    return { found, decorations: decorate(state, found) };
  },
  update: (value, tr) => {
    // 內容或語法樹（長文件會分段解析）改變才重新掃描；只移動游標時沿用候選
    const contentChanged = tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state);
    if (!contentChanged && !tr.selection) return value;
    const found = contentChanged ? findRichCandidates(tr.state) : value.found;
    return { found, decorations: decorate(tr.state, found) };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

// 公式區塊、Mermaid 是區塊 widget：上下間距一律用 padding，不用 margin（margin 量不到高度，點擊位置會偏掉）
export const richBlocksTheme = EditorView.theme({
  '.cm-math-block': { display: 'block', padding: '0.5em 0', textAlign: 'center', overflowX: 'auto' },
  '.cm-math-error, .cm-mermaid-error': { color: 'var(--status-danger)', fontSize: '0.875rem' },
  '.cm-mermaid': { display: 'block', padding: '0.5em 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' },
  '.cm-mermaid svg': { maxWidth: '100%', height: 'auto' },
  '.cm-footnote-ref': { fontSize: '0.75em', verticalAlign: 'super', color: 'var(--text-accent)' },
  '.cm-faint-mark': { color: 'var(--text-faint)' },
  '.cm-html-mark': { backgroundColor: 'var(--text-highlight-bg)', borderRadius: '2px' },
  '.cm-html-u, .cm-html-ins': { textDecoration: 'underline' },
  '.cm-html-sub': { verticalAlign: 'sub', fontSize: '0.8em' },
  '.cm-html-sup': { verticalAlign: 'super', fontSize: '0.8em' },
  '.cm-html-kbd': {
    padding: '0 4px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '3px',
    fontFamily: 'var(--font-monospace)',
    fontSize: '0.85em',
  },
  '.cm-html-small': { fontSize: '0.85em' },
  '.cm-html-b, .cm-html-strong': { fontWeight: '700' },
  '.cm-html-i, .cm-html-em': { fontStyle: 'italic' },
  '.cm-html-s, .cm-html-del': { textDecoration: 'line-through' },
});
