/**
 * 建立 CodeMirror 6 編輯器（規格書 F-ED-1）：Markdown（GFM＋Obsidian 語法）、即時預覽／原始碼模式、
 * 常用編輯操作（F-ED-7：復原／重做、搜尋與取代、多游標、清單自動延續、Tab 縮排、括號與格式符號配對）、
 * 格式快捷鍵（F-ED-8）、Ctrl+S（F-SAVE-2）、Ctrl+Enter 切換待辦、Ctrl＋點擊開啟連結（F-LINK-2）。
 */
import { t } from '../i18n';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, type Extension, Facet, Transaction } from '@codemirror/state';
import { drawSelection, EditorView, keymap, ViewPlugin } from '@codemirror/view';
import { minimalChange } from '../sync/diff';
import { insertLink, runFormat, toggleBold, toggleItalic, toggleTaskList } from './format';
import { markdownHighlighting } from './highlight';
import { type LinkAt, linkAt, openExternal } from './links';
import { ignoreSelection, livePreview, livePreviewTheme, toggleTaskAt } from './live-preview';
import { obsidianMarkdown } from './markdown-ext';
import { editSourceFacet, frontmatterOf, propertiesPreview, propertiesTheme } from './properties';
import { embedPreview, embedTheme, linkPreview } from './embeds';
import { richBlocks, richBlocksTheme } from './rich-blocks';
import { calloutFold, calloutFoldTheme } from './callout-fold';
import { tableCursorRedirect, tablePreview, tablePreviewTheme } from './table-preview';

/** 即時預覽、原始碼、閱讀模式（F-ED-2～F-ED-4） */
export type EditorMode = 'live' | 'source' | 'reading';

/**
 * 閱讀模式（F-ED-4）：和即時預覽同一套畫法，但全部畫出來（不顯示原文）、不能編輯，
 * 點連結直接開啟（不用按 Ctrl）。這個 facet 讓點擊的處理知道現在是閱讀模式。
 */
export const readingFacet = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

export interface EditorOptions {
  parent: HTMLElement;
  text: string;
  readOnly: boolean;
  mode?: EditorMode;
  onChange: (text: string) => void;
  /** 輸入法選字開始／結束（F-SAVE-8、F-ED-6） */
  onComposing?: (composing: boolean) => void;
  /** Ctrl+S（F-SAVE-2），以及勾選待辦後立即存檔（F-SYN-2） */
  onSave?: () => void;
  /** Ctrl+E（F-ED-5） */
  onToggleMode?: () => void;
  /** Ctrl+Shift+E：切換閱讀模式（F-ED-4） */
  onToggleReading?: () => void;
  /** Ctrl＋點擊筆記連結（外部網址由編輯器直接用新分頁開啟） */
  onOpenLink?: (link: Extract<LinkAt, { kind: 'note' }>) => void;
  /** Ctrl＋點擊標籤：搜尋這個標籤（F-SYN-3） */
  onOpenTag?: (tag: string) => void;
  /**
   * 貼上或拖曳進來的檔案（圖片等附件，F-ATT-6）：pos 是要插入嵌入語法的位置。
   * 回傳 true 表示已經處理（不讓瀏覽器做預設的貼上）。
   */
  onPasteFiles?: (files: File[], pos: number) => boolean;
  /** 其他擴充（例如 `[[` 自動完成） */
  extensions?: Extension[];
}

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--text-normal)', backgroundColor: 'var(--background-primary)' },
  // 筆記內容的字體大小用 --note-font-size（px），和介面的字體大小各自獨立（F-THEME-5）
  '.cm-scroller': { fontFamily: 'var(--font-interface)', fontSize: 'var(--note-font-size, 16px)', lineHeight: '1.6' },
  // 可讀行寬：內容置中，兩側留白（DESIGN.md Typography）；用 em 跟著筆記字體大小，每行字數維持差不多
  '.cm-content': { maxWidth: '46em', margin: '0 auto', padding: '2rem 0 40vh', caretColor: 'var(--text-normal)' },
  '.cm-line': { padding: '0 1.5rem' },
  // 唯讀時編輯區也能取得焦點（可以選取、複製），不畫整個區域的外框
  '&.cm-focused, .cm-content:focus, .cm-scroller:focus': { outline: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text-normal)' },
  // 按住 Ctrl 指在連結上：手形游標（連同裡面的元素，例如畫出來的連結文字）
  '.cm-content.cm-link-clickable, .cm-content.cm-link-clickable *': { cursor: 'pointer' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--text-selection)',
  },
  '.cm-searchMatch': { backgroundColor: 'var(--text-highlight-bg)', outline: '1px solid var(--status-warning)' },
  '.cm-searchMatch-selected': { backgroundColor: 'var(--text-selection)' },
  // 搜尋與取代面板（仿 Obsidian：編輯區上方一條）
  '.cm-panels': { backgroundColor: 'var(--background-secondary)', color: 'var(--text-normal)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--background-modifier-border)' },
  '.cm-panel.cm-search': { padding: '6px 12px', fontFamily: 'var(--font-interface)', fontSize: '0.875rem' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': { font: 'inherit', fontSize: '0.8125rem' },
  '.cm-textfield': {
    padding: '2px 6px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '4px',
    backgroundColor: 'var(--background-primary)',
    color: 'var(--text-normal)',
  },
  '.cm-button': {
    padding: '2px 8px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '4px',
    backgroundImage: 'none',
    backgroundColor: 'var(--background-primary)',
    color: 'var(--text-normal)',
  },
  // `[[` 自動完成清單
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'var(--font-interface)',
    fontSize: '0.875rem',
    maxHeight: '18em',
    minWidth: '16em',
    padding: '4px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px', borderRadius: '4px', lineHeight: '1.5' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--background-modifier-hover)',
    color: 'var(--text-normal)',
  },
  '.cm-completionDetail': { marginLeft: '0.75em', fontStyle: 'normal', fontSize: '0.8125rem', color: 'var(--text-muted)' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '600' },
  '.cm-tooltip': {
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '6px',
    backgroundColor: 'var(--background-primary)',
    color: 'var(--text-normal)',
    boxShadow: 'var(--shadow-overlay)',
  },
});

/** CodeMirror 內建介面文字的繁體中文翻譯（F-UI-11） */
const phrases = EditorState.phrases.of({
  Find: t('搜尋'),
  Replace: t('取代'),
  next: t('下一個'),
  previous: t('上一個'),
  all: t('全部'),
  'match case': t('大小寫相符'),
  'by word': t('全字相符'),
  regexp: t('規則運算式'),
  replace: t('取代'),
  'replace all': t('全部取代'),
  close: t('關閉'),
  'current match': t('目前符合項目'),
  'replaced $ matches': t('已取代 $ 處'),
  'replaced match on line $': t('已取代第 $ 行的符合項目'),
  'on line': t('在第'),
  'Go to line': t('跳到行號'),
  go: t('前往'),
  Completions: t('自動完成'),
});

/** 有選取文字時輸入這些符號：包住選取範圍（比照 Obsidian 的自動配對 Markdown 語法） */
const WRAP_MARKERS = new Set(['*', '_', '=', '~', '`']);
/**
 * 注音等中文輸入法在中文模式下，有些符號鍵會打出全形符號（例如 `=` 變成「＝」），
 * 這些也當成對應的半形 Markdown 符號來包住選取的文字。
 */
const FULL_WIDTH_MARKERS: Record<string, string> = { '＊': '*', '＿': '_', '＝': '=', '～': '~', '｀': '`' };

/** 輸入的文字是不是包住選取用的符號；是的話回傳半形符號 */
function wrapMarkerOf(text: string): string | null {
  return WRAP_MARKERS.has(text) ? text : (FULL_WIDTH_MARKERS[text] ?? null);
}

const wrapSelection = EditorView.inputHandler.of((view, _from, _to, text) => {
  const marker = wrapMarkerOf(text);
  if (!marker || view.composing || view.state.readOnly) return false;
  const { state } = view;
  if (state.selection.ranges.every((range) => range.empty)) return false;
  view.dispatch(
    state.changeByRange((range) =>
      range.empty
        ? { changes: { from: range.from, insert: text }, range: EditorSelection.cursor(range.from + text.length) }
        : {
            changes: [
              { from: range.from, insert: marker },
              { from: range.to, insert: marker },
            ],
            range: EditorSelection.range(range.from + 1, range.to + 1),
          },
    ),
    { userEvent: 'input.type' },
  );
  return true;
});

/**
 * 輸入法版本的「選取後輸入符號包住」：注音輸入法打 `=` 等符號時會經過選字（composition），
 * 瀏覽器會先用符號取代選取的文字，上面的 inputHandler 攔不到。
 * 做法：選字開始時記下選取的文字；選字結束後，如果結果正好是「選取範圍被換成一個符號」，就改回「符號包住原文字」。
 */
const wrapSelectionAfterComposition = ViewPlugin.fromClass(
  class {
    /** 選字開始時的選取範圍與文字（只處理單一選取範圍） */
    saved: { from: number; text: string; docLength: number } | null = null;
    constructor(readonly view: EditorView) {}

    start() {
      const { state } = this.view;
      const range = state.selection.main;
      this.saved =
        !state.readOnly && state.selection.ranges.length === 1 && !range.empty
          ? { from: range.from, text: state.sliceDoc(range.from, range.to), docLength: state.doc.length }
          : null;
    }

    end(data: string) {
      const saved = this.saved;
      this.saved = null;
      const marker = saved ? wrapMarkerOf(data) : null;
      if (!saved || !marker) return;
      // 等 CodeMirror 把選字的結果寫進文件後再檢查（compositionend 當下文件可能還沒更新）
      setTimeout(() => {
        const { state } = this.view;
        if (this.view.composing) return;
        const { from, text, docLength } = saved;
        const replaced =
          state.doc.length === docLength - text.length + data.length &&
          state.sliceDoc(from, from + data.length) === data &&
          state.selection.main.empty &&
          state.selection.main.head === from + data.length;
        if (!replaced) return;
        this.view.dispatch({
          changes: { from, to: from + data.length, insert: marker + text + marker },
          selection: EditorSelection.range(from + 1, from + 1 + text.length),
          userEvent: 'input.type',
        });
      }, 30);
    }
  },
  {
    eventHandlers: {
      compositionstart() {
        this.start();
      },
      compositionend(event) {
        this.end(event.data ?? '');
      },
    },
  },
);

/**
 * 滑鼠指在可以點開的連結上時，游標變成手形，讓使用者知道可以點：
 * - 即時預覽、原始碼模式：按住 Ctrl（Mac 是 Cmd）時。監聽整個視窗的按鍵：滑鼠先停在連結上、再按下 Ctrl 也會立刻變
 * - 閱讀模式：直接點就會開啟，所以不用按 Ctrl（2026-10-23 使用者要求）
 */
const linkHoverCursor = ViewPlugin.fromClass(
  class {
    /** 滑鼠最後的位置與指到的元素（離開編輯區時清掉） */
    mouse: { x: number; y: number; target: EventTarget | null } | null = null;
    readonly onKey = (event: KeyboardEvent) => this.refresh(event.ctrlKey || event.metaKey);
    readonly onBlur = () => this.refresh(false);

    constructor(readonly view: EditorView) {
      window.addEventListener('keydown', this.onKey);
      window.addEventListener('keyup', this.onKey);
      window.addEventListener('blur', this.onBlur);
    }

    refresh(modifier: boolean) {
      const active = modifier || this.view.state.facet(readingFacet);
      const pos = active && this.mouse ? pointedPos(this.view, this.mouse) : null;
      const onLink = pos !== null && linkAt(this.view.state, pos) !== null;
      this.view.contentDOM.classList.toggle('cm-link-clickable', onLink);
    }

    destroy() {
      window.removeEventListener('keydown', this.onKey);
      window.removeEventListener('keyup', this.onKey);
      window.removeEventListener('blur', this.onBlur);
    }
  },
  {
    eventHandlers: {
      mousemove(event) {
        this.mouse = { x: event.clientX, y: event.clientY, target: event.target };
        this.refresh(event.ctrlKey || event.metaKey);
      },
      mouseleave() {
        this.mouse = null;
        this.refresh(false);
      },
    },
  },
);

/**
 * 滑鼠點到的文件位置。點在圖片上時，用圖片本身的位置：
 * 用座標換算的話，點圖片右半邊會換算成嵌入語法「後面」的位置，判斷不到是這張圖（2026-10-23 使用者回報閱讀模式點圖片右邊沒反應）。
 */
function clickedPos(view: EditorView, event: MouseEvent): number | null {
  return pointedPos(view, { x: event.clientX, y: event.clientY, target: event.target });
}

/**
 * 滑鼠指到的文件位置（點擊與手形游標共用同一個判斷）：
 * - 指到圖片：用圖片本身的位置
 * - 指到行內的元素（連結文字、標籤等畫出來的 span）：用那個元素的位置，不受行高換算影響
 * - 其他（一般文字、行的空白處）：用座標換算
 */
function pointedPos(view: EditorView, mouse: { x: number; y: number; target: EventTarget | null }): number | null {
  const target = mouse.target instanceof Element ? mouse.target : null;
  const image = target?.closest('.cm-embed-image');
  if (image && view.contentDOM.contains(image)) return view.posAtDOM(image);
  if (target && target !== view.contentDOM && !target.classList.contains('cm-line') && target.closest('.cm-line') && view.contentDOM.contains(target)) {
    return view.posAtDOM(target);
  }
  return view.posAtCoords({ x: mouse.x, y: mouse.y });
}

/** Ctrl+Enter：切換待辦勾選；不是待辦的行變成待辦（比照 Obsidian） */
function toggleTasks(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const lines = new Set(view.state.selection.ranges.map((range) => view.state.doc.lineAt(range.head).from));
  let toggled = false;
  for (const from of [...lines].sort((a, b) => b - a)) toggled = toggleTaskAt(view, from) || toggled;
  return toggled || runFormat(view, toggleTaskList);
}

const modeCompartment = new Compartment();
const readOnlyCompartment = new Compartment();
const liveExtensions = (): Extension[] => [
        propertiesPreview,
        livePreview,
        livePreviewTheme,
        embedPreview,
        embedTheme,
        richBlocks,
        richBlocksTheme,
        calloutFold,
        calloutFoldTheme,
        tablePreview,
        tablePreviewTheme,
        tableCursorRedirect,
      ];
/**
 * 模式的擴充。閱讀模式另外加上「不能編輯」：放在唯讀設定（readOnlyCompartment）之前，CodeMirror 取第一個值，
 * 所以閱讀模式一定不能打字；切回其他模式時恢復原本的唯讀設定。
 */
const modeExtension = (mode: EditorMode): Extension =>
  mode === 'live'
    ? liveExtensions()
    : mode === 'reading'
      ? [readingFacet.of(true), ignoreSelection.of(true), EditorState.readOnly.of(true), EditorView.editable.of(false), ...liveExtensions()]
      : [];
const readOnlyExtension = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

/** 切換即時預覽／原始碼模式（F-ED-2、F-ED-3） */
export function setEditorMode(view: EditorView, mode: EditorMode): void {
  view.dispatch({ effects: modeCompartment.reconfigure(modeExtension(mode)) });
}

/** 切換唯讀（唯讀模式設定、另一個分頁正在編輯同一篇） */
export function setEditorReadOnly(view: EditorView, readOnly: boolean): void {
  view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyExtension(readOnly)) });
}

/**
 * 用新內容取代文件（例如改用 Drive 上的版本）。只取代中間不同的部分，游標與捲動位置盡量保留（F-CONF-4）。
 * addToHistory 為 false 時不進入復原記錄（背景自動載入別的裝置的修改時，Ctrl+Z 不會把它復原掉）。
 */
export function replaceDocument(view: EditorView, text: string, { addToHistory = true } = {}): void {
  const change = minimalChange(view.state.doc.toString(), text);
  if (!change) return;
  view.dispatch({ changes: change, annotations: addToHistory ? [] : [Transaction.addToHistory.of(false)] });
}

/** 一開始的游標位置：即時預覽且有 frontmatter 時放在 frontmatter 後面那一行，否則放在開頭 */
function initialCursor(text: string, mode: EditorMode): number {
  if (mode !== 'live') return 0;
  const front = frontmatterOf(text);
  return front ? Math.min(front.to + 1, text.length) : 0;
}

export function createEditor(options: EditorOptions): EditorView {
  return new EditorView({
    parent: options.parent,
    state: EditorState.create({
      doc: options.text,
      // 即時預覽時 frontmatter 是唯讀的屬性面板：游標一開始放在它後面，打字才不會被擋（F-SYN-4）
      selection: { anchor: initialCursor(options.text, options.mode ?? 'live') },
      extensions: [
        history(),
        drawSelection(),
        EditorState.allowMultipleSelections.of(true),
        // 多游標用 Alt＋點擊（Ctrl＋點擊留給開啟連結，和 Obsidian 相同）
        EditorView.clickAddsSelectionRange.of((event) => event.altKey),
        indentUnit.of('\t'),
        closeBrackets(),
        wrapSelection,
        wrapSelectionAfterComposition,
        linkHoverCursor,
        // 按住 Ctrl 停在連結上：預覽目標筆記（F-LINK-10）；嵌入的主題在所有模式都要有，浮窗才有樣式
        linkPreview,
        embedTheme,
        search({ top: true }),
        // 不標出「和選取文字相同的其他地方」：Obsidian 預設沒有，黃色底也會和 ==螢光== 搞混（2026-10-23 使用者決定拿掉）
        phrases,
        keymap.of([
          { key: 'Mod-b', run: (view) => runFormat(view, toggleBold) },
          { key: 'Mod-i', run: (view) => runFormat(view, toggleItalic) },
          { key: 'Mod-k', run: (view) => runFormat(view, insertLink) },
          { key: 'Mod-Enter', run: toggleTasks },
          { key: 'Mod-h', run: openSearchPanel, preventDefault: true },
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              options.onSave?.();
              return true;
            },
          },
          {
            key: 'Mod-Shift-e',
            preventDefault: true,
            run: () => {
              options.onToggleReading?.();
              return true;
            },
          },
          {
            key: 'Mod-e',
            preventDefault: true,
            run: () => {
              options.onToggleMode?.();
              return true;
            },
          },
          // Ctrl+/ 留給「快捷鍵一覽」（由編輯器主畫面處理）：擋掉 CodeMirror 預設的「切換註解」，事件照常往上傳
          { key: 'Mod-/', run: () => true },
          ...closeBracketsKeymap,
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        obsidianMarkdown(),
        markdownHighlighting,
        modeCompartment.of(modeExtension(options.mode ?? 'live')),
        readOnlyCompartment.of(readOnlyExtension(options.readOnly)),
        theme,
        propertiesTheme,
        // 屬性面板的「在原始碼中編輯」
        editSourceFacet.of(() => options.onToggleMode?.()),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': t('筆記內容') }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          options.onChange(update.state.doc.toString());
          // 勾選待辦後立即存檔（F-SYN-2）
          if (update.transactions.some((tr) => tr.isUserEvent('input.task'))) options.onSave?.();
        }),
        EditorView.domEventHandlers({
          paste: (event, view) => {
            const files = [...(event.clipboardData?.files ?? [])];
            if (files.length === 0 || !options.onPasteFiles) return false;
            const handled = options.onPasteFiles(files, view.state.selection.main.head);
            if (handled) event.preventDefault();
            return handled;
          },
          drop: (event, view) => {
            const files = [...(event.dataTransfer?.files ?? [])];
            if (files.length === 0 || !options.onPasteFiles) return false;
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
            const handled = options.onPasteFiles(files, pos);
            if (handled) event.preventDefault();
            return handled;
          },
          compositionstart: () => options.onComposing?.(true),
          compositionend: () => options.onComposing?.(false),
          mousedown: (event, view) => {
            // 閱讀模式直接點就開啟連結；其他模式要按住 Ctrl（Mac 是 Cmd）
            const reading = view.state.facet(readingFacet);
            if ((!reading && !(event.ctrlKey || event.metaKey)) || event.button !== 0) return false;
            const pos = clickedPos(view, event);
            const target = pos === null ? null : linkAt(view.state, pos);
            if (!target) return false;
            event.preventDefault();
            if (target.kind === 'external') openExternal(target.url);
            else if (target.kind === 'tag') options.onOpenTag?.(target.tag);
            else options.onOpenLink?.(target);
            return true;
          },
        }),
        ...(options.extensions ?? []),
      ],
    }),
  });
}
