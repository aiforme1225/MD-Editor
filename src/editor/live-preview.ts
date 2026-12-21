/**
 * 即時預覽（規格書 F-ED-2）。
 *
 * 游標所在的行顯示 Markdown 原始碼；其他行隱藏語法符號並套用排版：
 * 標題、粗體、斜體、刪除線、螢光、行內程式碼、分隔線、引用、Callout、程式碼區塊、
 * 連結（Markdown 連結、網址、`[[雙向連結]]`）、標籤、註解。表格見 table-preview.ts。
 * 清單符號和 Obsidian 一樣，只有游標在符號上時才顯示原始碼：項目清單的 `-` 畫成圓點，
 * 待辦的 `- [ ] ` 畫成可以點的勾選框（勾選只改 `[ ]`／`[x]` 這一個字元）。
 * 只改變顯示方式，從不改寫原文（鐵則 S-9）。
 *
 * 輸入法對策：選字（composition）進行中不重新計算裝飾，只讓既有裝飾跟著文字位移，
 * 選字結束後才更新，避免游標附近的 DOM 在選字時被改動而打斷選字或吃字。
 */
import { t } from '../i18n';
import { syntaxTree } from '@codemirror/language';
import { type EditorState, Facet, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { type NoteTarget, parseWikiLink } from './links';

const HEADING = /^ATXHeading([1-6])$/;
/** 只在游標不在這一行時隱藏的語法符號（行內程式碼的反引號另外判斷，程式碼區塊的 ``` 不隱藏） */
const HIDDEN_MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'HighlightMark']);
/** Callout 的第一行：`> [!type]` 加上可省略的折疊符號與標題 */
const CALLOUT = /^(\s*>\s*)(\[!([^\]\s]+)\])([+-]?)(.*)$/;

/** Obsidian 的 13 種內建 Callout（含別名）對應的顏色組 */
const CALLOUT_COLOR: Record<string, string> = {
  note: 'blue',
  info: 'blue',
  todo: 'blue',
  abstract: 'cyan',
  summary: 'cyan',
  tldr: 'cyan',
  tip: 'cyan',
  hint: 'cyan',
  important: 'cyan',
  success: 'green',
  check: 'green',
  done: 'green',
  question: 'orange',
  help: 'orange',
  faq: 'orange',
  warning: 'orange',
  caution: 'orange',
  attention: 'orange',
  failure: 'red',
  fail: 'red',
  missing: 'red',
  danger: 'red',
  error: 'red',
  bug: 'red',
  example: 'purple',
  quote: 'gray',
  cite: 'gray',
};

/**
 * 連結目標是否存在（`[[未建立的筆記]]` 以淡色顯示，F-LINK-1）。由 vault 的檔案清單提供；
 * 還沒有清單（單檔模式或載入中）時一律是 unknown，照一般連結顯示。
 */
export type LinkStatus = (target: NoteTarget) => 'resolved' | 'unresolved' | 'unknown';
export const linkStatus = Facet.define<LinkStatus, LinkStatus>({
  combine: (values) => values.at(-1) ?? (() => 'unknown'),
});

/**
 * 不管游標在哪裡，全部都畫出來（不顯示原文）：用在嵌入的筆記（唯讀、沒有游標，F-ATT-4），
 * 否則游標預設所在的第一行會一直顯示原文。
 */
export const ignoreSelection = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

class HorizontalRuleWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const hr = document.createElement('span');
    hr.className = 'cm-lp-hr';
    hr.setAttribute('aria-label', t('分隔線'));
    return hr;
  }
}

class BulletWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    // 用 CSS 畫圓點，不用文字符號
    const bullet = document.createElement('span');
    bullet.className = 'cm-lp-bullet';
    bullet.setAttribute('aria-hidden', 'true');
    return bullet;
  }
}

/** 文字標籤（Callout 標題、Dataview 說明） */
class LabelWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly className: string,
  ) {
    super();
  }

  override eq(other: LabelWidget): boolean {
    return other.text === this.text && other.className === this.className;
  }

  toDOM(): HTMLElement {
    const label = document.createElement('span');
    label.className = this.className;
    label.textContent = this.text;
    return label;
  }
}

/** 待辦的 `- [ ] ` 開頭：`-` 與 `[` 之間可以有多個空白 */
const TASK_PREFIX = /^[-*+]\s+\[([ xX])\]/;

/** 切換一行待辦的勾選狀態；不是待辦時回傳 false */
export function toggleTaskAt(view: EditorView, lineFrom: number): boolean {
  const line = view.state.doc.lineAt(lineFrom);
  const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
  const match = TASK_PREFIX.exec(line.text.slice(indent));
  if (!match) return false;
  const mark = line.from + indent + match[0].length - 2;
  const checked = match[1] !== ' ';
  view.dispatch({ changes: { from: mark, to: mark + 1, insert: checked ? ' ' : 'x' }, userEvent: 'input.task' });
  return true;
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly readOnly: boolean,
  ) {
    super();
  }

  override eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.readOnly === this.readOnly;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'cm-lp-task';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-lp-checkbox';
    box.checked = this.checked;
    box.disabled = this.readOnly;
    box.setAttribute('aria-label', this.checked ? t('已完成的待辦') : t('未完成的待辦'));
    // 不讓編輯器移動游標；勾選狀態由原始碼決定，改完原始碼後重畫
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('click', (event) => {
      event.preventDefault();
      if (!view.state.readOnly) toggleTaskAt(view, view.posAtDOM(wrapper));
    });
    wrapper.append(box);
    return wrapper;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const hide = Decoration.replace({});
const bulletMark = Decoration.replace({ widget: new BulletWidget() });
const taskDone = Decoration.line({ class: 'cm-lp-task-done' });
const headingLine = (level: number) => Decoration.line({ class: `cm-lp-h${level}` });
const strong = Decoration.mark({ class: 'cm-lp-strong' });
const emphasis = Decoration.mark({ class: 'cm-lp-em' });
const inlineCode = Decoration.mark({ class: 'cm-lp-code' });
const strikethrough = Decoration.mark({ class: 'cm-lp-strike' });
const highlight = Decoration.mark({ class: 'cm-lp-highlight' });
const tag = Decoration.mark({ class: 'cm-lp-tag' });
const comment = Decoration.mark({ class: 'cm-lp-comment' });
const link = Decoration.mark({ class: 'cm-lp-link' });
const unresolvedLink = Decoration.mark({ class: 'cm-lp-link cm-lp-link-unresolved' });
const quoteLine = Decoration.line({ class: 'cm-lp-quote' });
const codeLine = Decoration.line({ class: 'cm-lp-codeblock' });
const codeFence = Decoration.line({ class: 'cm-lp-codeblock cm-lp-codefence' });
const horizontalRule = Decoration.replace({ widget: new HorizontalRuleWidget() });
const calloutLine = (color: string, first: boolean, last: boolean) =>
  Decoration.line({
    class: `cm-lp-callout cm-lp-callout-${color}${first ? ' cm-lp-callout-title' : ''}${last ? ' cm-lp-callout-last' : ''}`,
  });

/** 計算可見範圍內的即時預覽裝飾。不依賴 DOM，方便單元測試。 */
export function computeLivePreview(state: EditorState, ranges: readonly { from: number; to: number }[]): DecorationSet {
  const activeLines = new Set<number>();
  const showAll = state.facet(ignoreSelection);
  for (const range of showAll ? [] : state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let n = first; n <= last; n++) activeLines.add(n);
  }
  const isActive = (pos: number) => activeLines.has(state.doc.lineAt(pos).number);
  /** 選取範圍和這段文字重疊（游標剛好在兩端不算，按下工具列按鈕後才能直接看到勾選框） */
  const touches = (from: number, to: number) => !showAll && state.selection.ranges.some((range) => range.from < to && range.to > from);
  const status = state.facet(linkStatus);

  const decorations: Range<Decoration>[] = [];
  const tree = syntaxTree(state);
  /** Callout 的 `[!type]` 會被解析成連結，要跳過 */
  const calloutMarkers = new Set<number>();

  /** 每一行加上同一個 line 裝飾 */
  const eachLine = (from: number, to: number, decoration: (line: number, first: boolean, last: boolean) => Decoration) => {
    const first = state.doc.lineAt(from).number;
    const last = state.doc.lineAt(to).number;
    for (let n = first; n <= last; n++) decorations.push(decoration(n, n === first, n === last).range(state.doc.line(n).from));
  };

  for (const { from, to } of ranges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        const heading = HEADING.exec(node.name);
        if (heading) {
          decorations.push(headingLine(Number(heading[1])).range(state.doc.lineAt(node.from).from));
          return;
        }
        switch (node.name) {
          case 'StrongEmphasis':
            decorations.push(strong.range(node.from, node.to));
            return;
          case 'Emphasis':
            decorations.push(emphasis.range(node.from, node.to));
            return;
          case 'InlineCode':
            decorations.push(inlineCode.range(node.from, node.to));
            return;
          case 'Strikethrough':
            decorations.push(strikethrough.range(node.from, node.to));
            return;
          case 'Highlight':
            decorations.push(highlight.range(node.from, node.to));
            return;
          case 'Tag':
            decorations.push(tag.range(node.from, node.to));
            return false;
          case 'Comment':
          case 'CommentBlock':
            decorations.push(comment.range(node.from, node.to));
            return false;
          case 'Blockquote': {
            const firstLine = state.doc.lineAt(node.from);
            const callout = CALLOUT.exec(firstLine.text);
            if (callout) {
              const type = (callout[3] ?? '').toLowerCase();
              const color = CALLOUT_COLOR[type] ?? 'blue';
              eachLine(node.from, node.to, (_, first, last) => calloutLine(color, first, last));
              const markerFrom = firstLine.from + (callout[1]?.length ?? 0);
              calloutMarkers.add(markerFrom);
              if (!isActive(firstLine.from)) {
                // `[!note]` 與折疊符號換成標題；沒有自訂標題時用類型名稱（比照 Obsidian）
                const markerTo = markerFrom + (callout[2]?.length ?? 0) + (callout[4]?.length ?? 0);
                const rest = callout[5] ?? '';
                if (rest.trim()) {
                  decorations.push(hide.range(markerFrom, markerTo + rest.length - rest.trimStart().length));
                } else {
                  const widget = new LabelWidget(type.charAt(0).toUpperCase() + type.slice(1), 'cm-lp-callout-label');
                  decorations.push(Decoration.replace({ widget }).range(markerFrom, markerTo));
                }
              }
            } else {
              eachLine(node.from, node.to, () => quoteLine);
            }
            return;
          }
          case 'QuoteMark':
            if (!isActive(node.from)) {
              const next = state.doc.sliceString(node.to, node.to + 1);
              decorations.push(hide.range(node.from, next === ' ' ? node.to + 1 : node.to));
            }
            return;
          case 'FencedCode': {
            const active = [...activeLines].some(
              (n) => n >= state.doc.lineAt(node.from).number && n <= state.doc.lineAt(node.to).number,
            );
            eachLine(node.from, node.to, (_, first, last) => ((first || last) && !active ? codeFence : codeLine));
            const info = node.node.getChild('CodeInfo');
            const language = info ? state.doc.sliceString(info.from, info.to).toLowerCase() : '';
            if (language === 'dataview' || language === 'dataviewjs') {
              const widget = new LabelWidget(t('Dataview 查詢（僅在 Obsidian 中執行）'), 'cm-lp-code-label');
              decorations.push(Decoration.widget({ widget, side: 1 }).range(state.doc.lineAt(node.from).to));
            }
            return false;
          }
          case 'Link': {
            const url = node.node.getChild('URL');
            const marks = node.node.getChildren('LinkMark');
            const open = marks[0];
            const close = marks[1];
            if (calloutMarkers.has(node.from) || !url || !open || !close) return false;
            if (close.from > open.to) decorations.push(link.range(open.to, close.from));
            if (!isActive(node.from)) {
              decorations.push(hide.range(open.from, open.to), hide.range(close.from, node.to));
            }
            return false;
          }
          case 'Image':
            return false;
          case 'Autolink': {
            const url = node.node.getChild('URL');
            if (url) decorations.push(link.range(url.from, url.to));
            if (url && !isActive(node.from)) {
              decorations.push(hide.range(node.from, url.from), hide.range(url.to, node.to));
            }
            return false;
          }
          case 'URL':
            decorations.push(link.range(node.from, node.to));
            return;
          case 'WikiLink':
          case 'Embed': {
            const open = node.name === 'Embed' ? 3 : 2;
            const innerFrom = node.from + open;
            const innerTo = node.to - 2;
            const parts = parseWikiLink(state.doc.sliceString(innerFrom, innerTo));
            const style = node.name === 'WikiLink' && status(parts) === 'unresolved' ? unresolvedLink : link;
            if (node.name === 'Embed' || isActive(node.from)) {
              if (innerTo > innerFrom) decorations.push(style.range(innerFrom, innerTo));
              return false;
            }
            const displayFrom = innerFrom + parts.displayFrom;
            decorations.push(hide.range(node.from, displayFrom), hide.range(innerTo, node.to));
            if (innerTo > displayFrom) decorations.push(style.range(displayFrom, innerTo));
            return false;
          }
          case 'ListMark':
            if (node.node.parent?.parent?.name !== 'BulletList') return;
            {
              const taskMarker = node.node.nextSibling?.name === 'Task' ? node.node.nextSibling.firstChild : null;
              if (taskMarker?.name === 'TaskMarker') {
                const checked = state.doc.sliceString(taskMarker.from + 1, taskMarker.to - 1).toLowerCase() === 'x';
                const end = state.doc.sliceString(taskMarker.to, taskMarker.to + 1) === ' ' ? taskMarker.to + 1 : taskMarker.to;
                if (checked) decorations.push(taskDone.range(state.doc.lineAt(node.from).from));
                if (!touches(node.from, end)) {
                  const widget = new CheckboxWidget(checked, state.readOnly);
                  decorations.push(Decoration.replace({ widget }).range(node.from, end));
                }
              } else if (!touches(node.from, node.to)) {
                decorations.push(bulletMark.range(node.from, node.to));
              }
            }
            return;
          case 'HorizontalRule':
            if (!isActive(node.from)) decorations.push(horizontalRule.range(node.from, node.to));
            return;
          case 'CodeMark':
            if (node.node.parent?.name === 'InlineCode' && !isActive(node.from)) {
              decorations.push(hide.range(node.from, node.to));
            }
            return;
          case 'HeaderMark':
            if (!isActive(node.from)) {
              // 連同 `#` 後面的空白一起隱藏
              const next = state.doc.sliceString(node.to, node.to + 1);
              decorations.push(hide.range(node.from, next === ' ' ? node.to + 1 : node.to));
            }
            return;
          default:
            if (HIDDEN_MARKS.has(node.name) && !isActive(node.from) && node.from < node.to) {
              decorations.push(hide.range(node.from, node.to));
            }
        }
      },
    });
  }

  return Decoration.set(decorations, true);
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    /** 選字期間延後的重算，選字結束後補做 */
    stale = false;

    constructor(readonly view: EditorView) {
      this.decorations = computeLivePreview(view.state, view.visibleRanges);
    }

    update(update: ViewUpdate) {
      if (update.view.composing || update.view.compositionStarted) {
        // 選字中：不重算，只位移（R7）
        this.decorations = this.decorations.map(update.changes);
        this.stale = true;
        return;
      }
      if (
        this.stale ||
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.facet(linkStatus) !== update.state.facet(linkStatus) ||
        update.startState.readOnly !== update.state.readOnly
      ) {
        this.recompute();
      }
    }

    recompute() {
      this.stale = false;
      this.decorations = computeLivePreview(this.view.state, this.view.visibleRanges);
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    eventHandlers: {
      // 選字結束不一定會產生編輯器更新，這裡主動補算並重繪
      compositionend(_event, view) {
        if (!this.stale) return;
        requestAnimationFrame(() => {
          if (view.composing) return;
          this.recompute();
          view.dispatch({});
        });
      },
    },
  },
);

export const livePreviewTheme = EditorView.baseTheme({
  // 字級、粗細和 Obsidian 預設主題相同（--h1-size～--h6-size、可變字體的 --h1-weight～--h6-weight，
  // 2026-11-04 從安裝的 Obsidian 查到）；顏色也和 Obsidian 一樣沿用內文。
  // 字型沒有這些中間粗細時，瀏覽器會用最接近的字重顯示（Obsidian 也一樣）
  '.cm-lp-h1': { fontSize: '1.618em', fontWeight: '700' },
  '.cm-lp-h2': { fontSize: '1.462em', fontWeight: '680' },
  '.cm-lp-h3': { fontSize: '1.318em', fontWeight: '660' },
  '.cm-lp-h4': { fontSize: '1.188em', fontWeight: '640' },
  '.cm-lp-h5': { fontSize: '1.076em', fontWeight: '620' },
  '.cm-lp-h6': { fontSize: '1em', fontWeight: '600' },
  '.cm-lp-strong': { fontWeight: '700' },
  '.cm-lp-em': { fontStyle: 'italic' },
  '.cm-lp-code': {
    fontFamily: 'var(--font-monospace)',
    fontSize: '0.9em',
    padding: '0.1em 0.25em',
    borderRadius: '3px',
    backgroundColor: 'var(--code-background)',
  },
  '.cm-lp-strike': { textDecoration: 'line-through' },
  '.cm-lp-highlight': { backgroundColor: 'var(--text-highlight-bg)', borderRadius: '2px' },
  '.cm-lp-tag': {
    padding: '0 0.35em',
    borderRadius: '1em',
    color: 'var(--text-accent)',
    backgroundColor: 'var(--tag-background)',
  },
  // 註解是使用者寫的內容，要讀得清楚：用次要文字色（faint 只有約 3.5:1）
  '.cm-lp-comment': { color: 'var(--text-muted)' },
  '.cm-lp-link': { color: 'var(--text-accent)', textDecoration: 'underline', textUnderlineOffset: '2px' },
  '.cm-lp-link-unresolved': { opacity: '0.6', textDecorationStyle: 'dashed' },
  // 引用線和 Callout 底色都和文字欄的左緣對齊（行本身左右各留 1.5rem）
  '.cm-lp-quote': {
    marginLeft: '1.5rem',
    borderLeft: '2px solid var(--background-modifier-border)',
    paddingLeft: '12px !important',
  },
  // 比照 Obsidian 預設主題：整塊淡色底＋小圓角，沒有粗的彩色左框
  '.cm-lp-callout': {
    margin: '0 1.5rem',
    backgroundColor: 'var(--callout-bg)',
    padding: '0 12px !important',
  },
  '.cm-lp-callout-title': {
    fontWeight: '600',
    color: 'var(--callout-color)',
    paddingTop: '6px !important',
    borderTopLeftRadius: '4px',
    borderTopRightRadius: '4px',
  },
  '.cm-lp-callout-last': { paddingBottom: '6px !important', borderBottomLeftRadius: '4px', borderBottomRightRadius: '4px' },
  '.cm-lp-callout-label': { fontWeight: '600' },
  '.cm-lp-callout-blue': { '--callout-color': 'var(--callout-blue)', '--callout-bg': 'var(--callout-blue-bg)' },
  '.cm-lp-callout-cyan': { '--callout-color': 'var(--callout-cyan)', '--callout-bg': 'var(--callout-cyan-bg)' },
  '.cm-lp-callout-green': { '--callout-color': 'var(--callout-green)', '--callout-bg': 'var(--callout-green-bg)' },
  '.cm-lp-callout-orange': { '--callout-color': 'var(--callout-orange)', '--callout-bg': 'var(--callout-orange-bg)' },
  '.cm-lp-callout-red': { '--callout-color': 'var(--callout-red)', '--callout-bg': 'var(--callout-red-bg)' },
  '.cm-lp-callout-purple': { '--callout-color': 'var(--callout-purple)', '--callout-bg': 'var(--callout-purple-bg)' },
  '.cm-lp-callout-gray': { '--callout-color': 'var(--callout-gray)', '--callout-bg': 'var(--callout-gray-bg)' },
  '.cm-lp-codeblock': {
    fontFamily: 'var(--font-monospace)',
    fontSize: '0.9em',
    backgroundColor: 'var(--code-background)',
  },
  '.cm-lp-codefence': { color: 'var(--text-faint)', fontSize: '0.8em' },
  '.cm-lp-code-label': {
    marginLeft: '1em',
    fontFamily: 'var(--font-interface)',
    fontSize: '0.85em',
    color: 'var(--text-muted)',
  },
  '.cm-lp-bullet': {
    display: 'inline-block',
    width: '5px',
    height: '5px',
    margin: '0 0.3em 0 0.15em',
    borderRadius: '50%',
    verticalAlign: 'middle',
    backgroundColor: 'var(--text-muted)',
  },
  '.cm-lp-task': { display: 'inline-block', marginRight: '0.4em' },
  '.cm-lp-checkbox': { margin: '0', verticalAlign: 'middle', cursor: 'pointer', accentColor: 'var(--interactive-accent)' },
  '.cm-lp-task-done': { color: 'var(--text-muted)', textDecoration: 'line-through' },
  '.cm-lp-hr': {
    display: 'inline-block',
    width: '100%',
    verticalAlign: 'middle',
    borderTop: '1px solid var(--background-modifier-border)',
  },
});
