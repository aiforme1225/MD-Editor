/**
 * 格式工具列與快捷鍵的指令（規格書 F-ED-11、F-ED-8）。只插入標準 Markdown 語法。
 *
 * 每個指令都是 `(state) => TransactionSpec | null` 的純函式，不依賴畫面，方便單元測試；
 * 由 runFormat() 套用到編輯器。中文輸入法選字中、唯讀時不動作。
 */
import { t } from '../i18n';
import { ChangeSet, type ChangeSpec, EditorSelection, type EditorState, type Line, type SelectionRange, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { activeTableCell, runInTableCell } from './table-preview';

export type FormatCommand = (state: EditorState) => TransactionSpec | null;

/** 套用格式指令；選字中或唯讀時不動作（F-ED-11）。焦點在表格儲存格裡時，只有行內格式有作用 */
export function runFormat(view: EditorView, command: FormatCommand): boolean {
  if (view.composing || view.state.readOnly) return false;
  const cell = activeTableCell(view);
  if (cell) return INLINE_COMMANDS.has(command) && runInTableCell(view, cell, command);
  const spec = command(view.state);
  if (!spec) return false;
  view.dispatch({ ...spec, scrollIntoView: true, userEvent: 'input.format' });
  view.focus();
  return true;
}

// ---- 行內格式：粗體、斜體、刪除線、螢光、行內程式碼 ----

/**
 * 有選取時：選取範圍兩側已經有符號就移除，沒有就加上；沒有選取時插入一對符號，游標放中間。
 */
export function toggleInline(marker: string): FormatCommand {
  return (state) =>
    state.changeByRange((range) => {
      const { from, to } = range;
      const before = state.sliceDoc(from - marker.length, from);
      const after = state.sliceDoc(to, to + marker.length);

      if (before === marker && after === marker && !isPartOfLongerRun(state, from - marker.length, to + marker.length, marker)) {
        return {
          changes: [
            { from: from - marker.length, to: from },
            { from: to, to: to + marker.length },
          ],
          range: EditorSelection.range(from - marker.length, to - marker.length),
        };
      }

      const selected = state.sliceDoc(from, to);
      if (selected.length >= marker.length * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
        return {
          changes: { from, to, insert: selected.slice(marker.length, -marker.length) },
          range: EditorSelection.range(from, to - marker.length * 2),
        };
      }

      return {
        changes: [
          { from, insert: marker },
          { from: to, insert: marker },
        ],
        range: EditorSelection.range(from + marker.length, to + marker.length),
      };
    });
}

/** 避免把 `**粗體**` 的其中一個 `*` 當成斜體符號移除 */
function isPartOfLongerRun(state: EditorState, start: number, end: number, marker: string): boolean {
  const ch = marker[0] ?? '';
  return state.sliceDoc(start - 1, start) === ch || state.sliceDoc(end, end + 1) === ch;
}

export const toggleBold = toggleInline('**');
export const toggleItalic = toggleInline('*');
export const toggleStrikethrough = toggleInline('~~');
export const toggleHighlight = toggleInline('==');
export const toggleInlineCode = toggleInline('`');

// ---- 整行格式：標題、清單、待辦、引用 ----

const HEADING = /^(\s*)(#{1,6}) /;

/** 設定標題層級；已經是同一層級就取消（變回內文） */
export function toggleHeading(level: number): FormatCommand {
  return (state) => {
    const lines = selectedLines(state);
    const allSame = lines.every((line) => HEADING.exec(line.text)?.[2]?.length === level);
    return withCursorAfter(
      state,
      lines.map((line) => {
        const match = HEADING.exec(line.text);
        const indent = match?.[1] ?? /^\s*/.exec(line.text)?.[0] ?? '';
        const removeTo = line.from + (match ? match[0].length : indent.length);
        return { from: line.from + indent.length, to: removeTo, insert: allSame ? '' : `${'#'.repeat(level)} ` };
      }),
    );
  };
}

interface LinePrefix {
  pattern: RegExp;
  insert: (index: number) => string;
}

const PREFIXES = {
  bullet: { pattern: /^[-*+] (?!\[[ xX]\] )/, insert: () => '- ' },
  ordered: { pattern: /^\d+[.)] /, insert: (i: number) => `${i + 1}. ` },
  task: { pattern: /^[-*+] \[[ xX]\] /, insert: () => '- [ ] ' },
  quote: { pattern: /^> ?/, insert: () => '> ' },
} satisfies Record<string, LinePrefix>;

/** 清單、待辦、引用都會先移除其他清單符號，避免疊成「- 1. 」 */
const ANY_LIST = /^(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/;

/**
 * 選取範圍內的每一行都已經有這個符號就移除，否則加上（保留縮排）。
 * 加上符號時，下一行如果是一般文字，中間補一個空行（見 separateFollowing）。
 */
export function toggleLinePrefix(kind: keyof typeof PREFIXES): FormatCommand {
  const prefix: LinePrefix = PREFIXES[kind];
  return (state) => {
    const lines = selectedLines(state);
    const allHave = lines.every((line) => prefix.pattern.test(stripIndent(line.text)));
    return withCursorAfter(
      state,
      lines.map((line, index) => {
        const indent = /^\s*/.exec(line.text)?.[0] ?? '';
        const body = line.text.slice(indent.length);
        const start = line.from + indent.length;
        if (allHave) {
          const match = prefix.pattern.exec(body);
          return { from: start, to: start + (match?.[0].length ?? 0) };
        }
        const existing = kind === 'quote' ? null : ANY_LIST.exec(body);
        return { from: start, to: start + (existing?.[0].length ?? 0), insert: prefix.insert(index) };
      }),
      allHave ? [] : separateFollowing(state, lines, kind === 'quote' ? QUOTE_LINE : LIST_OR_QUOTE),
    );
  };
}

/** 引用的下一行是這些開頭時，本來就是同一個區塊（不用補空行） */
const QUOTE_LINE = /^\s*>/;
/** 清單的下一行是清單項目、引用或有縮排（巢狀內容）時，不用補空行 */
const LIST_OR_QUOTE = /^(?:\s+\S|\s*(?:[-*+] |\d+[.)] |>))/;

/**
 * 「懶惰續行」（CommonMark 的 lazy continuation，Obsidian 也照這個規則解讀）：
 * 引用、Callout、清單的下一行如果直接接一般文字，那行文字會被併進同一個引用或清單項目。
 * 例如只選第一行按「引用」，`> 第一行` 下面的第二、三行在 Obsidian 也會顯示成引用。
 * 所以在每一段選取的最後一行後面，如果下一行是一般文字，就補一個空行，讓後面的文字留在外面（2026-10-23 使用者回報）。
 */
function separateFollowing(state: EditorState, lines: readonly Line[], sameBlock: RegExp): ChangeSpec[] {
  const selected = new Set(lines.map((line) => line.number));
  return lines.flatMap((line) => {
    const next = line.number + 1;
    if (selected.has(next) || next > state.doc.lines) return [];
    const text = state.doc.line(next).text;
    return text.trim() === '' || sameBlock.test(text) ? [] : [{ from: line.to, insert: '\n' }];
  });
}

export const toggleBulletList = toggleLinePrefix('bullet');
export const toggleOrderedList = toggleLinePrefix('ordered');
export const toggleTaskList = toggleLinePrefix('task');
export const toggleQuote = toggleLinePrefix('quote');

// ---- 插入：連結、程式碼區塊、Callout、表格、分隔線 ----

/** `[選取文字](游標)`；沒有選取時 `[游標]()` */
export const insertLink: FormatCommand = (state) =>
  state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const insert = `[${text}]()`;
    const cursor = text ? range.from + text.length + 3 : range.from + 1;
    return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(cursor) };
  });

/**
 * 內部連結（手機工具列用，手機鍵盤打 `[[` 要切換好幾次）：
 * 沒有選取時插入 `[[]]`、游標放中間（接著由 `[[` 自動完成列出筆記）；有選取時包成 `[[選取文字]]`、游標放後面
 */
export const insertWikilink: FormatCommand = (state) =>
  state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const cursor = text ? range.from + text.length + 4 : range.from + 2;
    return { changes: { from: range.from, to: range.to, insert: `[[${text}]]` }, range: EditorSelection.cursor(cursor) };
  });

/** 可以在表格儲存格裡使用的指令 */
const INLINE_COMMANDS = new Set<FormatCommand>([
  toggleBold,
  toggleItalic,
  toggleStrikethrough,
  toggleHighlight,
  toggleInlineCode,
  insertLink,
  insertWikilink,
]);

/** 用 ``` 包住選取的行；沒有選取時插入空的程式碼區塊 */
export const insertCodeBlock: FormatCommand = (state) => {
  const range = state.selection.main;
  if (!range.empty) {
    const first = state.doc.lineAt(range.from);
    const last = state.doc.lineAt(range.to);
    return {
      changes: [
        { from: first.from, insert: '```\n' },
        { from: last.to, insert: '\n```' },
      ],
      selection: EditorSelection.cursor(first.from + 3),
    };
  }
  return insertBlock(state, '```\n', '\n```');
};

/** Callout：`> [!note] ` 開頭，選取的行加上 `> `；下一行是一般文字時補空行（見 separateFollowing） */
export const insertCallout: FormatCommand = (state) => {
  const range = state.selection.main;
  if (!range.empty) {
    const lines = selectedLines(state);
    const first = lines[0];
    if (!first) return null;
    return withCursorAfter(
      state,
      [{ from: first.from, insert: '> [!note]\n' }, ...lines.map((line) => ({ from: line.from, insert: '> ' }))],
      separateFollowing(state, lines.slice(-1), QUOTE_LINE),
    );
  }
  return insertBlock(state, '> [!note] ', '\n> ');
};

export const insertTable: FormatCommand = (state) =>
  insertBlock(state, '| ', t(' | 欄位 |\n| --- | --- |\n|  |  |'), t('欄位'));

export const insertHorizontalRule: FormatCommand = (state) => insertBlock(state, '---\n', '');

/**
 * 在游標處插入一個區塊，自成一段：游標放在 before 與 after 之間；placeholder 會被選取，方便直接打字取代。
 *
 * 前後會自動補空行，避免 Obsidian（CommonMark）把區塊和相鄰的文字連在一起解讀：
 * - 上一行有文字時先空一行：否則 `---` 會把上一行變成標題（setext 標題），表格也不會成立
 * - 下一行有文字時後面空一行：否則文字會被併進表格或 Callout
 * - 分隔線插在檔案開頭時先空一行：否則 `---` 會被當成屬性（frontmatter）的開頭
 */
function insertBlock(state: EditorState, before: string, after: string, placeholder = ''): TransactionSpec {
  const pos = state.selection.main.head;
  const line = state.doc.lineAt(pos);
  const textOf = (n: number) => (n >= 1 && n <= state.doc.lines ? state.doc.line(n).text : null);
  const hasText = (text: string | null) => text !== null && text.trim() !== '';
  const leadFor = (previous: string | null) =>
    hasText(previous) ? '\n' : previous === null && before.startsWith('---') ? '\n' : '';

  let from: number;
  let to: number;
  let lead: string;
  let trail: string;
  if (!hasText(line.text)) {
    // 空行：直接用這一行
    from = line.from;
    to = line.to;
    lead = leadFor(textOf(line.number - 1));
    trail = hasText(textOf(line.number + 1)) ? '\n' : '';
  } else if (pos === line.from) {
    // 游標在一行文字的開頭：區塊插在這一行上面
    from = to = line.from;
    lead = leadFor(textOf(line.number - 1));
    trail = '\n\n';
  } else {
    // 其他：區塊插在這一行下面
    from = to = line.to;
    lead = '\n\n';
    trail = hasText(textOf(line.number + 1)) ? '\n' : '';
  }

  const start = from + lead.length + before.length;
  return {
    changes: { from, to, insert: `${lead}${before}${placeholder}${after}${trail}` },
    selection: EditorSelection.range(start, start + placeholder.length),
  };
}

/**
 * 套用整行格式的變更，游標跟著移到插入的符號後面：
 * 在空行按「清單」後可以直接打字，不用再把游標移到「- 」右邊。
 * after 是補在行尾的空行：游標停在原本那一行，不會跟著跑到空行上。
 */
function withCursorAfter(state: EditorState, list: ChangeSpec[], after: ChangeSpec[] = []): TransactionSpec {
  const prefixes = state.changes(list);
  const breaks = ChangeSet.of(after, state.doc.length).map(prefixes);
  return {
    changes: prefixes.compose(breaks),
    selection: state.selection.map(prefixes, 1).map(breaks, -1),
  };
}

function selectedLines(state: EditorState) {
  const seen = new Set<number>();
  const lines = [];
  for (const range of state.selection.ranges) {
    for (const line of linesIn(state, range)) {
      if (seen.has(line.number)) continue;
      seen.add(line.number);
      lines.push(line);
    }
  }
  return lines.sort((a, b) => a.from - b.from);
}

function linesIn(state: EditorState, range: SelectionRange) {
  const first = state.doc.lineAt(range.from).number;
  // 選取範圍結束在下一行的行首時，不包含那一行
  const endLine = state.doc.lineAt(range.to);
  const last = !range.empty && range.to === endLine.from && endLine.number > first ? endLine.number - 1 : endLine.number;
  const lines = [];
  for (let n = first; n <= last; n++) lines.push(state.doc.line(n));
  return lines;
}

function stripIndent(text: string): string {
  return text.replace(/^\s*/, '');
}
