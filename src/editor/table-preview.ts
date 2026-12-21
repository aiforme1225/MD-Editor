/**
 * 即時預覽的表格（規格書 F-ED-2）：和 Obsidian 一樣，表格一律畫成真正的表格，直接在儲存格裡打字；
 * 滑鼠移到表格上時，右邊和下面會出現「＋」新增欄、列；在儲存格按右鍵可以插入、刪除欄列和設定對齊。
 * 要看表格的原始碼請切換到原始碼模式（Ctrl+E）。
 *
 * 寫回原始碼的方式：
 * - 改一格的文字：只取代原始碼中那一格的內容，同一列的其他字元原封不動
 * - 新增、刪除欄列、改對齊：只重寫真的有變的行（新的一列、改了對齊的分隔列、加減欄時每一列），
 *   沒變的行原文照抄（Obsidian 對齊外掛排好的空白也保留，規格書 3.4「不自動重新排版」）
 * - 引用或 Callout 裡的表格（每行開頭是 `> `）：前綴不算儲存格，寫回時保留原本的前綴
 *
 * 儲存格是 widget 裡的 contenteditable 元素。CodeMirror 會忽略 widget 內部的事件、選取與 DOM 變動，
 * 所以由這裡自己把儲存格的文字寫回原始碼；寫回後表格結構沒變時，updateDOM 會沿用原本的 DOM，
 * 游標與輸入法選字都不會被打斷。儲存格以純文字顯示與編輯（textContent，不會執行 HTML）。
 *
 * 取代整個區塊的裝飾必須由 StateField 提供（CodeMirror 的規定），所以和 live-preview.ts 分開。
 */
import { t } from '../i18n';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type Range, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, runScopeHandlers, WidgetType } from '@codemirror/view';
import type { FormatCommand } from './format';
import { renderInline } from './inline-render';

export type Align = 'left' | 'center' | 'right' | null;

export interface ParsedTable {
  header: string[];
  align: Align[];
  rows: string[][];
}

/** 表格的原始碼，每個儲存格保留原始寫法（含 `\|` 跳脫），重新排版時照抄 */
export interface TableModel {
  header: string[];
  delimiter: string[];
  rows: string[][];
}

interface CellRange {
  from: number;
  to: number;
}

/**
 * 一行表格中每個儲存格內容（去掉前後空白）的位置。去掉頭尾的 `|`，以未跳脫的 `|` 分隔。
 * 空儲存格回傳 `| ` 後面的位置，讓打字時變成 `| 文字 |`。
 */
export function cellRanges(line: string): CellRange[] {
  const pipes: number[] = [];
  for (let i = 0; i < line.length; i++) if (line[i] === '|' && line[i - 1] !== '\\') pipes.push(i);
  let start = 0;
  let end = line.length;
  const first = line.search(/\S/);
  if (first >= 0 && pipes[0] === first) {
    start = first + 1;
    pipes.shift();
  }
  const last = line.trimEnd().length - 1;
  if (pipes.length > 0 && pipes[pipes.length - 1] === last) {
    end = last;
    pipes.pop();
  }

  const segment = (from: number, to: number): CellRange => {
    let a = from;
    let b = to;
    while (a < b && /\s/.test(line[a] ?? '')) a++;
    while (b > a && /\s/.test(line[b - 1] ?? '')) b--;
    if (a < b) return { from: a, to: b };
    const pos = Math.min(from + (line[from] === ' ' ? 1 : 0), to);
    return { from: pos, to: pos };
  };
  const ranges: CellRange[] = [];
  let from = start;
  for (const pipe of pipes) {
    ranges.push(segment(from, pipe));
    from = pipe + 1;
  }
  ranges.push(segment(from, end));
  return ranges;
}

const unescapeCell = (raw: string) => raw.replace(/\\\|/g, '|');

/** 引用或 Callout 裡的表格：每行開頭的 `>`（可以多層，例如 `> > `） */
const QUOTE_PREFIX = /^(?:[ \t]*>[ \t]?)+/;

/** 一行表格拆成引用前綴與表格本身 */
export function splitPrefix(line: string): { prefix: string; body: string } {
  const prefix = QUOTE_PREFIX.exec(line)?.[0] ?? '';
  return { prefix, body: line.slice(prefix.length) };
}

/** 儲存格的文字寫回原始碼：換行變空白、`|` 跳脫成 `\|` */
export function escapeCell(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/ /g, ' ').trim().replace(/\|/g, '\\|');
}

/** 把一行表格拆成儲存格文字 */
export function splitRow(line: string): string[] {
  return cellRanges(line).map((range) => unescapeCell(line.slice(range.from, range.to)));
}

export function parseModel(source: string): TableModel | null {
  // 引用前綴不算儲存格
  const lines = source.split('\n').map((line) => splitPrefix(line).body);
  const [headerLine, delimiterLine, ...bodyLines] = lines;
  if (headerLine === undefined || delimiterLine === undefined) return null;
  const raw = (line: string) => cellRanges(line).map((range) => line.slice(range.from, range.to));
  const header = raw(headerLine);
  // 每一列的儲存格數量對齊表頭（GFM 規則：多的捨棄、少的補空白）
  const fit = (cells: string[], fill: string) => header.map((_, i) => cells[i] ?? fill);
  return {
    header,
    delimiter: fit(raw(delimiterLine), '---'),
    rows: bodyLines.filter((line) => line.trim() !== '').map((line) => fit(raw(line), '')),
  };
}

const alignOf = (delimiter: string): Align => {
  const left = delimiter.startsWith(':');
  const right = delimiter.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
};

export function parseTable(source: string): ParsedTable | null {
  const model = parseModel(source);
  if (!model) return null;
  return {
    header: model.header.map(unescapeCell),
    align: model.delimiter.map(alignOf),
    rows: model.rows.map((row) => row.map(unescapeCell)),
  };
}

export function serializeTable(model: TableModel): string {
  return [model.header, model.delimiter, ...model.rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
}

const sameCells = (a: readonly string[] | undefined, b: readonly string[]) => !!a && a.length === b.length && a.every((cell, i) => cell === b[i]);

/**
 * 結構改變後的表格原始碼：內容沒變的行照抄原文（含原本的空白排列與引用前綴），只有變了的行重新產生。
 * 內容列依序比對，插入或刪除一列時其他列都能對上原本的行。
 */
export function serializePreserving(source: string, next: TableModel): string {
  const lines = source.split('\n').filter((line) => splitPrefix(line).body.trim() !== '');
  const prefix = splitPrefix(lines[0] ?? '').prefix;
  const before = parseModel(source);
  const fresh = (cells: string[]) => `${prefix}| ${cells.join(' | ')} |`;
  if (!before) return serializeTable(next).split('\n').map((line) => prefix + line).join('\n');
  const out = [
    sameCells(before.header, next.header) ? (lines[0] ?? fresh(next.header)) : fresh(next.header),
    sameCells(before.delimiter, next.delimiter) ? (lines[1] ?? fresh(next.delimiter)) : fresh(next.delimiter),
  ];
  let j = 0;
  for (const row of next.rows) {
    if (sameCells(before.rows[j], row)) {
      out.push(lines[j + 2] ?? fresh(row));
      j++;
    } else if (sameCells(before.rows[j + 1], row)) {
      // 原本的第 j 列被刪掉了
      out.push(lines[j + 3] ?? fresh(row));
      j += 2;
    } else {
      // 新插入的一列（或欄數改變、整列都不同）
      out.push(fresh(row));
    }
  }
  return out.join('\n');
}

// ---- 表格結構的操作（純函式，回傳新的 TableModel）。列的編號不含表頭：0 是第一列內容 ----

const copy = (model: TableModel): TableModel => ({
  header: [...model.header],
  delimiter: [...model.delimiter],
  rows: model.rows.map((row) => [...row]),
});

export function insertRow(model: TableModel, index: number): TableModel {
  const next = copy(model);
  next.rows.splice(index, 0, model.header.map(() => ''));
  return next;
}

export function deleteRow(model: TableModel, index: number): TableModel {
  const next = copy(model);
  next.rows.splice(index, 1);
  return next;
}

export function insertColumn(model: TableModel, index: number): TableModel {
  const next = copy(model);
  next.header.splice(index, 0, '');
  next.delimiter.splice(index, 0, '---');
  for (const row of next.rows) row.splice(index, 0, '');
  return next;
}

/** 至少保留一欄 */
export function deleteColumn(model: TableModel, index: number): TableModel {
  if (model.header.length <= 1) return model;
  const next = copy(model);
  next.header.splice(index, 1);
  next.delimiter.splice(index, 1);
  for (const row of next.rows) row.splice(index, 1);
  return next;
}

export function setAlign(model: TableModel, column: number, align: Align): TableModel {
  const next = copy(model);
  next.delimiter[column] = align === 'left' ? ':---' : align === 'center' ? ':---:' : align === 'right' ? '---:' : '---';
  return next;
}

/**
 * 修改一格文字時，原始碼要做的變更（位置相對於表格開頭）。row 0 是表頭、1 起是內容列。
 * 這一列的儲存格比表頭少時，在列尾補上。內容沒變時回傳 null。
 */
export function cellEdit(source: string, row: number, column: number, text: string) {
  const lines = source.split('\n');
  const index = row === 0 ? 0 : row + 1;
  const fullLine = lines[index];
  if (fullLine === undefined) return null;
  // 引用前綴之後才是表格本身，位置要加上前綴的長度
  const { prefix, body: line } = splitPrefix(fullLine);
  let offset = prefix.length;
  for (let i = 0; i < index; i++) offset += (lines[i]?.length ?? 0) + 1;
  const insert = escapeCell(text);
  const ranges = cellRanges(line);
  const range = ranges[column];
  if (range) {
    if (line.slice(range.from, range.to) === insert) return null;
    return { from: offset + range.from, to: offset + range.to, insert };
  }
  if (insert === '') return null;
  const trimmed = line.trimEnd();
  const hasTrailingPipe = trimmed.length > 1 && trimmed.endsWith('|') && !trimmed.endsWith('\\|');
  const missing = column - ranges.length;
  const cells = Array.from({ length: missing + 1 }, (_, i) => (i === missing ? insert : ''));
  const append = (hasTrailingPipe ? '' : ' |') + cells.map((cell) => ` ${cell} |`).join('');
  return { from: offset + trimmed.length, to: offset + line.length, insert: append };
}

// ---- 畫面 ----

const CELL_SELECTOR = '.cm-lp-cell';

interface CellPosition {
  row: number;
  column: number;
}

/** 讀出儲存格目前的文字（瀏覽器可能放入不換行空白或換行） */
function readCell(cell: HTMLElement): string {
  return (cell.textContent ?? '').replace(/[\r\n]+/g, ' ').replace(/ /g, ' ');
}

function positionOf(cell: HTMLElement): CellPosition {
  return { row: Number(cell.dataset.row), column: Number(cell.dataset.col) };
}

function placeCaret(cell: HTMLElement, where: 'start' | 'end'): void {
  const selection = cell.ownerDocument.getSelection();
  if (!selection) return;
  const range = cell.ownerDocument.createRange();
  range.selectNodeContents(cell);
  range.collapse(where === 'start');
  selection.removeAllRanges();
  selection.addRange(range);
}

/** 游標在儲存格文字中的位置（字元數） */
function caretOffsets(cell: HTMLElement): CellRange | null {
  const selection = cell.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!cell.contains(range.startContainer) || !cell.contains(range.endContainer)) return null;
  const measure = (node: Node, offset: number) => {
    const before = cell.ownerDocument.createRange();
    before.selectNodeContents(cell);
    before.setEnd(node, offset);
    return before.toString().length;
  };
  return { from: measure(range.startContainer, range.startOffset), to: measure(range.endContainer, range.endOffset) };
}

function setCaretOffsets(cell: HTMLElement, from: number, to: number): void {
  const text = cell.firstChild;
  const selection = cell.ownerDocument.getSelection();
  if (!selection) return;
  if (!text || text.nodeType !== Node.TEXT_NODE) {
    placeCaret(cell, 'end');
    return;
  }
  const length = text.textContent?.length ?? 0;
  const range = cell.ownerDocument.createRange();
  range.setStart(text, Math.min(from, length));
  range.setEnd(text, Math.min(to, length));
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * 儲存格的內容：編輯中顯示原始文字，其他時候把粗體、連結等畫出來（原始文字放在 data-raw）
 */
function showCell(cell: HTMLElement, text: string): void {
  cell.dataset.raw = text;
  if (cell.dataset.editing) cell.textContent = text;
  else cell.replaceChildren(renderInline(text));
}

/** 開始編輯一格：換成原始文字 */
function beginEdit(cell: HTMLElement): void {
  if (cell.dataset.editing) return;
  cell.dataset.editing = 'true';
  cell.textContent = cell.dataset.raw ?? '';
  placeCaret(cell, 'end');
}

/** 結束編輯：畫出格式 */
function endEdit(cell: HTMLElement): void {
  if (!cell.dataset.editing) return;
  delete cell.dataset.editing;
  delete cell.dataset.composing;
  showCell(cell, readCell(cell).trim());
}

function makeEditable(cell: HTMLElement): void {
  try {
    cell.contentEditable = 'plaintext-only';
  } catch {
    // 不支援 plaintext-only 的瀏覽器
    cell.contentEditable = 'true';
  }
  cell.spellcheck = false;
}

/** 表格在原始碼中的範圍（由 widget 的 DOM 找回，文件改過之後也正確） */
function tableRange(view: EditorView, wrapper: HTMLElement): CellRange | null {
  const pos = view.posAtDOM(wrapper);
  let found: CellRange | null = null;
  view.state.field(tablePreview, false)?.between(pos, pos, (from, to) => {
    if (from !== pos) return;
    found = { from, to };
    return false;
  });
  return found;
}

function focusCell(view: EditorView, from: number, target: CellPosition, where: 'start' | 'end' = 'end'): void {
  for (const wrapper of view.contentDOM.querySelectorAll<HTMLElement>('.cm-lp-table')) {
    if (view.posAtDOM(wrapper) !== from) continue;
    const cell = wrapper.querySelector<HTMLElement>(`${CELL_SELECTOR}[data-row="${target.row}"][data-col="${target.column}"]`);
    if (!cell) return;
    cell.focus();
    placeCaret(cell, where);
    return;
  }
}

/** 把儲存格的文字寫回原始碼 */
function commitCell(view: EditorView, wrapper: HTMLElement, cell: HTMLElement): void {
  const range = tableRange(view, wrapper);
  if (!range) return;
  const { row, column } = positionOf(cell);
  const edit = cellEdit(view.state.doc.sliceString(range.from, range.to), row, column, readCell(cell));
  if (!edit) return;
  const from = range.from + edit.from;
  view.dispatch({
    changes: { from, to: range.from + edit.to, insert: edit.insert },
    selection: { anchor: from + edit.insert.length },
    userEvent: 'input.table',
  });
}

/** 改變表格結構，再把焦點放到指定的儲存格 */
function restructure(
  view: EditorView,
  wrapper: HTMLElement,
  change: (model: TableModel) => TableModel,
  focus: (model: TableModel) => CellPosition,
): void {
  const range = tableRange(view, wrapper);
  if (!range) return;
  const model = parseModel(view.state.doc.sliceString(range.from, range.to));
  if (!model) return;
  const next = change(model);
  const source = view.state.doc.sliceString(range.from, range.to);
  view.dispatch({ changes: { from: range.from, to: range.to, insert: serializePreserving(source, next) }, userEvent: 'input.table' });
  focusCell(view, range.from, focus(next));
}

/** 離開表格，把游標放到表格的上一行或下一行；表格在檔案開頭或結尾時先補一個空行 */
function leaveTable(view: EditorView, wrapper: HTMLElement, side: 'before' | 'after'): void {
  const range = tableRange(view, wrapper);
  if (!range) return;
  if (side === 'before') {
    if (range.from === 0) view.dispatch({ changes: { from: 0, insert: '\n' }, selection: { anchor: 0 }, userEvent: 'input.table' });
    else view.dispatch({ selection: { anchor: range.from - 1 }, userEvent: 'input.table' });
  } else if (range.to >= view.state.doc.length) {
    view.dispatch({ changes: { from: range.to, insert: '\n' }, selection: { anchor: range.to + 1 }, userEvent: 'input.table' });
  } else {
    view.dispatch({ selection: { anchor: range.to + 1 }, userEvent: 'input.table' });
  }
  view.focus();
}

function tableSize(wrapper: HTMLElement) {
  return {
    rows: wrapper.querySelectorAll('tr').length,
    columns: wrapper.querySelectorAll(`thead ${CELL_SELECTOR}`).length,
  };
}

function onCellKeydown(view: EditorView, wrapper: HTMLElement, cell: HTMLElement, event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return;
  const { row, column } = positionOf(cell);
  const { rows, columns } = tableSize(wrapper);
  const mod = event.ctrlKey || event.metaKey;

  if (mod && !event.altKey && event.key.length === 1) {
    const key = event.key.toLowerCase();
    // 全選、複製、貼上、剪下交給瀏覽器（只作用在這一格）
    if ('acvx'.includes(key)) return;
    // 其他快捷鍵（復原、粗體、存檔、切換模式…）交給編輯器
    const handled = runScopeHandlers(view, event, 'editor');
    if (handled || key === 'z' || key === 'y') event.preventDefault();
    return;
  }

  const go = (target: CellPosition, where: 'start' | 'end' = 'end') => {
    event.preventDefault();
    const range = tableRange(view, wrapper);
    if (range) focusCell(view, range.from, target, where);
  };
  const addRowAndGo = (target: CellPosition) => {
    event.preventDefault();
    restructure(view, wrapper, (model) => insertRow(model, model.rows.length), () => target);
  };
  const caret = caretOffsets(cell);
  const length = readCell(cell).length;

  switch (event.key) {
    case 'Tab':
      if (event.shiftKey) {
        if (column > 0) go({ row, column: column - 1 });
        else if (row > 0) go({ row: row - 1, column: columns - 1 });
        else event.preventDefault();
      } else if (column < columns - 1) go({ row, column: column + 1 });
      else if (row < rows - 1) go({ row: row + 1, column: 0 });
      else addRowAndGo({ row: rows, column: 0 });
      return;
    case 'Enter':
      if (event.shiftKey) event.preventDefault();
      else if (row < rows - 1) go({ row: row + 1, column });
      else addRowAndGo({ row: rows, column });
      return;
    case 'ArrowUp':
      event.preventDefault();
      if (row > 0) go({ row: row - 1, column });
      else leaveTable(view, wrapper, 'before');
      return;
    case 'ArrowDown':
      event.preventDefault();
      if (row < rows - 1) go({ row: row + 1, column });
      else leaveTable(view, wrapper, 'after');
      return;
    case 'ArrowLeft':
      if (!caret || caret.from !== 0 || caret.to !== 0 || event.shiftKey) return;
      if (column > 0) go({ row, column: column - 1 });
      else if (row > 0) go({ row: row - 1, column: columns - 1 });
      return;
    case 'ArrowRight':
      if (!caret || caret.from !== length || caret.to !== length || event.shiftKey) return;
      if (column < columns - 1) go({ row, column: column + 1 }, 'start');
      else if (row < rows - 1) go({ row: row + 1, column: 0 }, 'start');
      return;
    case 'Escape':
      event.preventDefault();
      leaveTable(view, wrapper, 'after');
      return;
  }
}

interface MenuItem {
  label: string;
  enabled: boolean;
  change: (model: TableModel) => TableModel;
  focus: (model: TableModel) => CellPosition;
}

/** 儲存格的右鍵選單：插入、刪除欄列與對齊 */
function openMenu(view: EditorView, wrapper: HTMLElement, cell: HTMLElement, event: MouseEvent): void {
  event.preventDefault();
  wrapper.querySelector('.cm-lp-table-menu')?.remove();
  const { row, column } = positionOf(cell);
  const { columns } = tableSize(wrapper);
  const body = row - 1;
  const aligns = [
    [t('靠左對齊'), 'left'],
    [t('置中對齊'), 'center'],
    [t('靠右對齊'), 'right'],
  ] as const;
  const groups: MenuItem[][] = [
    [
      { label: t('在上方插入列'), enabled: row > 0, change: (m) => insertRow(m, body), focus: () => ({ row, column }) },
      { label: t('在下方插入列'), enabled: true, change: (m) => insertRow(m, row), focus: () => ({ row: row + 1, column }) },
      { label: t('在左側插入欄'), enabled: true, change: (m) => insertColumn(m, column), focus: () => ({ row, column }) },
      {
        label: t('在右側插入欄'),
        enabled: true,
        change: (m) => insertColumn(m, column + 1),
        focus: () => ({ row, column: column + 1 }),
      },
    ],
    [
      {
        label: t('刪除列'),
        enabled: row > 0,
        change: (m) => deleteRow(m, body),
        focus: (m) => ({ row: Math.min(row, m.rows.length), column }),
      },
      {
        label: t('刪除欄'),
        enabled: columns > 1,
        change: (m) => deleteColumn(m, column),
        focus: (m) => ({ row, column: Math.min(column, m.header.length - 1) }),
      },
    ],
    aligns.map(([label, align]) => ({
      label,
      enabled: true,
      change: (m: TableModel) => setAlign(m, column, align),
      focus: () => ({ row, column }),
    })),
  ];

  const menu = document.createElement('div');
  menu.className = 'cm-lp-table-menu';
  menu.setAttribute('role', 'menu');
  const onOutside = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) close();
  };
  const close = () => {
    menu.remove();
    document.removeEventListener('mousedown', onOutside, true);
  };
  groups.forEach((items, index) => {
    if (index > 0) {
      const separator = document.createElement('div');
      separator.className = 'cm-lp-table-menu-sep';
      menu.append(separator);
    }
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = item.label;
      button.disabled = !item.enabled;
      button.addEventListener('mousedown', (e) => e.preventDefault());
      button.addEventListener('click', () => {
        close();
        restructure(view, wrapper, item.change, item.focus);
      });
      menu.append(button);
    }
  });
  menu.addEventListener('keydown', (e) => {
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      buttons[(current + step + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close();
      cell.focus();
    }
  });

  // 用鍵盤（選單鍵）開啟時沒有滑鼠座標，改用儲存格的位置，並把焦點放到第一個選項
  const fromKeyboard = event.clientX === 0 && event.clientY === 0;
  const anchor = fromKeyboard ? cell.getBoundingClientRect() : { left: event.clientX, top: event.clientY };
  const rect = wrapper.getBoundingClientRect();
  menu.style.left = `${anchor.left - rect.left}px`;
  menu.style.top = `${anchor.top - rect.top}px`;
  wrapper.append(menu);
  document.addEventListener('mousedown', onOutside, true);
  if (fromKeyboard) menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
}

function attachEditing(view: EditorView, wrapper: HTMLElement): void {
  const cellOf = (event: Event) => (event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(CELL_SELECTOR) : null);
  wrapper.addEventListener('input', (event) => {
    const cell = cellOf(event);
    if (cell && !(event as InputEvent).isComposing) commitCell(view, wrapper, cell);
  });
  wrapper.addEventListener('compositionstart', (event) => {
    const cell = cellOf(event);
    if (cell) cell.dataset.composing = 'true';
  });
  wrapper.addEventListener('compositionend', (event) => {
    const cell = cellOf(event);
    if (!cell) return;
    delete cell.dataset.composing;
    commitCell(view, wrapper, cell);
  });
  wrapper.addEventListener('focusout', (event) => {
    const cell = cellOf(event);
    if (cell) endEdit(cell);
  });
  wrapper.addEventListener('focusin', (event) => {
    // 編輯器的游標跟著移到這一格的原始碼，讓其他行照常顯示預覽
    const cell = cellOf(event);
    if (cell) beginEdit(cell);
    const range = cell && tableRange(view, wrapper);
    if (!cell || !range) return;
    const { row } = positionOf(cell);
    const line = view.state.doc.lineAt(range.from).number + (row === 0 ? 0 : row + 1);
    if (line > view.state.doc.lines) return;
    const text = view.state.doc.line(line);
    const { prefix, body } = splitPrefix(text.text);
    const cellRange = cellRanges(body)[positionOf(cell).column];
    view.dispatch({ selection: { anchor: text.from + (cellRange ? prefix.length + cellRange.to : text.length) }, userEvent: 'input.table' });
  });
  wrapper.addEventListener('keydown', (event) => {
    const cell = cellOf(event);
    if (cell) onCellKeydown(view, wrapper, cell, event);
  });
  wrapper.addEventListener('contextmenu', (event) => {
    const cell = cellOf(event);
    if (cell) openMenu(view, wrapper, cell, event);
  });
}

function addButton(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  // Lucide 的 plus 圖示（和工具列同一套線條圖示）
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M5 12h14', 'M12 5v14']) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  button.append(svg);
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', onClick);
  return button;
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly readOnly: boolean,
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return other.source === this.source && other.readOnly === this.readOnly;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-lp-table';
    wrapper.dataset.readonly = String(this.readOnly);
    const table = parseTable(this.source);
    if (!table) {
      wrapper.textContent = this.source;
      return wrapper;
    }

    const element = document.createElement('table');
    const addRow = (parent: HTMLElement, cells: string[], tag: 'th' | 'td', row: number) => {
      const tr = document.createElement('tr');
      cells.forEach((text, column) => {
        const cell = document.createElement(tag);
        cell.className = 'cm-lp-cell';
        cell.dataset.row = String(row);
        cell.dataset.col = String(column);
        showCell(cell, text);
        cell.style.textAlign = table.align[column] ?? '';
        if (!this.readOnly) makeEditable(cell);
        tr.append(cell);
      });
      parent.append(tr);
    };
    const thead = document.createElement('thead');
    addRow(thead, table.header, 'th', 0);
    const tbody = document.createElement('tbody');
    table.rows.forEach((row, index) => addRow(tbody, row, 'td', index + 1));
    element.append(thead, tbody);

    const scroll = document.createElement('div');
    scroll.className = 'cm-lp-table-scroll';
    scroll.append(element);
    const grid = document.createElement('div');
    grid.className = 'cm-lp-table-grid';
    grid.append(scroll);

    if (!this.readOnly) {
      grid.append(
        addButton('cm-lp-table-add-col', t('新增欄'), () =>
          restructure(
            view,
            wrapper,
            (m) => insertColumn(m, m.header.length),
            (m) => ({ row: 0, column: m.header.length - 1 }),
          ),
        ),
        addButton('cm-lp-table-add-row', t('新增列'), () =>
          restructure(
            view,
            wrapper,
            (m) => insertRow(m, m.rows.length),
            (m) => ({ row: m.rows.length, column: 0 }),
          ),
        ),
      );
      attachEditing(view, wrapper);
    }
    wrapper.append(grid);
    return wrapper;
  }

  /** 表格結構沒變時沿用原本的 DOM，只更新文字不同的儲存格（打字中的那一格不會被打斷） */
  override updateDOM(dom: HTMLElement): boolean {
    if (dom.dataset.readonly !== String(this.readOnly)) return false;
    const table = parseTable(this.source);
    if (!table) return false;
    const rows = [...dom.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll<HTMLElement>(CELL_SELECTOR)]);
    const texts = [table.header, ...table.rows];
    if (rows.length !== texts.length || rows.some((cells) => cells.length !== table.header.length)) return false;
    texts.forEach((cells, r) =>
      cells.forEach((text, c) => {
        const cell = rows[r]?.[c];
        if (!cell) return;
        cell.style.textAlign = table.align[c] ?? '';
        if (!cell.dataset.editing) {
          if (cell.dataset.raw !== text) showCell(cell, text);
          return;
        }
        cell.dataset.raw = text;
        if (readCell(cell).trim() === text || cell.dataset.composing) return;
        cell.textContent = text;
        placeCaret(cell, 'end');
      }),
    );
    return true;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function buildTables(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'Table') return;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(node.to).to;
      const widget = new TableWidget(state.doc.sliceString(from, to), state.readOnly);
      decorations.push(Decoration.replace({ widget, block: true }).range(from, to));
      return false;
    },
  });
  return Decoration.set(decorations);
}

export const tablePreview = StateField.define<DecorationSet>({
  create: buildTables,
  update(decorations, tr) {
    if (tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state) || tr.startState.readOnly !== tr.state.readOnly) {
      return buildTables(tr.state);
    }
    return decorations.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** 目前焦點所在的表格儲存格（不在儲存格裡時是 null） */
export function activeTableCell(view: EditorView): HTMLElement | null {
  const active = view.root.activeElement;
  if (!(active instanceof HTMLElement) || !view.contentDOM.contains(active)) return null;
  return active.closest<HTMLElement>(CELL_SELECTOR);
}

/**
 * 在儲存格裡套用行內格式（粗體、斜體…）：把儲存格的文字當成一份小文件，套用同一個格式指令。
 * 結果會換行的指令不適用於儲存格，回傳 false。
 */
export function runInTableCell(view: EditorView, cell: HTMLElement, command: FormatCommand): boolean {
  const wrapper = cell.closest<HTMLElement>('.cm-lp-table');
  const caret = caretOffsets(cell);
  if (!wrapper || !caret || cell.dataset.composing) return false;
  const before = EditorState.create({ doc: readCell(cell), selection: EditorSelection.range(caret.from, caret.to) });
  const spec = command(before);
  if (!spec) return false;
  const after = before.update(spec).state;
  const result = after.doc.toString();
  if (result.includes('\n')) return false;
  cell.textContent = result;
  setCaretOffsets(cell, after.selection.main.from, after.selection.main.to);
  commitCell(view, wrapper, cell);
  return true;
}

/**
 * 編輯器的游標碰到表格時，改把焦點放進儲存格，避免直接改到表格的原始碼：
 * - 用方向鍵上下移動：CodeMirror 會整個跳過表格，這裡改成進入表格的第一列（往下）或最後一列（往上）
 * - 其他方式（例如刪除後）落在表格的原始碼上：進入最近的儲存格
 */
export const tableCursorRedirect = EditorView.updateListener.of((update) => {
  if (!update.selectionSet || !update.view.hasFocus) return;
  if (update.transactions.some((tr) => tr.isUserEvent('input.table') || tr.isUserEvent('select.pointer'))) return;
  const { main } = update.state.selection;
  if (!main.empty) return;
  const { doc } = update.state;
  const before = update.startState.selection.main.head;
  const moved = !update.docChanged && update.transactions.some((tr) => tr.isUserEvent('select'));
  const lineOf = (pos: number) => doc.lineAt(Math.min(pos, doc.length)).number;

  let found: { range: CellRange; entry: 'first' | 'last' } | null = null;
  update.state.field(tablePreview, false)?.between(Math.min(before, main.head), Math.max(before, main.head), (from, to) => {
    const range = { from, to };
    if (main.head >= from && main.head <= to) {
      found = { range, entry: before < from ? 'first' : 'last' };
    } else if (moved && before < from && main.head > to && lineOf(before) === lineOf(from) - 1) {
      found = { range, entry: 'first' };
    } else if (moved && before > to && main.head < from && lineOf(before) === lineOf(to) + 1) {
      found = { range, entry: 'last' };
    }
    if (found) return false;
  });
  const hit = found as { range: CellRange; entry: 'first' | 'last' } | null;
  if (!hit) return;
  const view = update.view;
  // 更新進行中不能移動焦點，排到下一個畫面
  requestAnimationFrame(() => {
    const model = parseModel(view.state.doc.sliceString(hit.range.from, Math.min(hit.range.to, view.state.doc.length)));
    if (!model) return;
    const first = hit.entry === 'first';
    focusCell(view, hit.range.from, { row: first ? 0 : model.rows.length, column: 0 }, 'start');
  });
});

export const tablePreviewTheme = EditorView.baseTheme({
  // 左右留白和一般文字行（.cm-line）相同，表格才會和文字對齊
  '.cm-lp-table': { position: 'relative', padding: '4px 1.5rem' },
  '.cm-lp-table-grid': {
    display: 'inline-grid',
    gridTemplateColumns: 'minmax(0, auto) 20px',
    gridTemplateRows: 'auto 20px',
    gap: '2px',
    maxWidth: '100%',
    verticalAlign: 'top',
  },
  '.cm-lp-table-scroll': { overflowX: 'auto', minWidth: '0' },
  '.cm-lp-table table': { borderCollapse: 'collapse', fontSize: '0.95em' },
  '.cm-lp-table th, .cm-lp-table td': {
    minWidth: '4em',
    height: '1.6em',
    padding: '4px 10px',
    border: '1px solid var(--background-modifier-border)',
    textAlign: 'left',
    verticalAlign: 'top',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    outline: 'none',
    cursor: 'text',
  },
  '.cm-lp-table th': { fontWeight: '600', backgroundColor: 'var(--background-secondary)' },
  '.cm-lp-cell:focus': { boxShadow: 'inset 0 0 0 2px var(--interactive-accent)' },
  '.cm-lp-table-add-col, .cm-lp-table-add-row': {
    display: 'grid',
    placeItems: 'center',
    border: 'none',
    borderRadius: '4px',
    padding: '0',
    font: 'inherit',
    lineHeight: '1',
    color: 'var(--text-muted)',
    backgroundColor: 'var(--background-secondary)',
    cursor: 'pointer',
    opacity: '0',
    transition: 'opacity 120ms ease-out',
  },
  '.cm-lp-table-add-col': { gridColumn: '2', gridRow: '1' },
  '.cm-lp-table-add-row': { gridColumn: '1', gridRow: '2' },
  '.cm-lp-table:hover .cm-lp-table-add-col, .cm-lp-table:hover .cm-lp-table-add-row, .cm-lp-table:focus-within .cm-lp-table-add-col, .cm-lp-table:focus-within .cm-lp-table-add-row':
    { opacity: '1' },
  '.cm-lp-table-add-col:hover, .cm-lp-table-add-row:hover, .cm-lp-table-add-col:focus-visible, .cm-lp-table-add-row:focus-visible':
    { color: 'var(--text-normal)', backgroundColor: 'var(--background-modifier-hover)', opacity: '1' },
  // 沒有滑鼠游標的裝置（觸控）一直顯示「＋」
  '@media (hover: none)': { '.cm-lp-table-add-col, .cm-lp-table-add-row': { opacity: '1' } },
  '.cm-lp-table-menu': {
    position: 'absolute',
    zIndex: '10',
    minWidth: '10em',
    padding: '4px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '6px',
    backgroundColor: 'var(--background-primary)',
    boxShadow: 'var(--shadow-overlay)',
  },
  '.cm-lp-table-menu button': {
    display: 'block',
    width: '100%',
    padding: '4px 10px',
    border: 'none',
    borderRadius: '4px',
    font: 'inherit',
    fontSize: '0.9em',
    textAlign: 'left',
    color: 'var(--text-normal)',
    backgroundColor: 'transparent',
    cursor: 'pointer',
  },
  '.cm-lp-table-menu button:hover:not(:disabled), .cm-lp-table-menu button:focus-visible': {
    backgroundColor: 'var(--background-modifier-hover)',
    outline: 'none',
  },
  '.cm-lp-table-menu button:disabled': { color: 'var(--text-muted)', opacity: '0.5', cursor: 'default' },
  '.cm-lp-table-menu-sep': { height: '1px', margin: '4px 6px', backgroundColor: 'var(--background-modifier-border)' },
});
