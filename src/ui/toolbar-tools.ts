/**
 * 格式工具列的按鈕清單（規格書 F-ED-11）：每個代號的名稱、快捷鍵、圖示與動作。
 * 工具列（Toolbar.svelte）與自訂工具列的對話框（ToolbarCustomizer.svelte）都從這裡取。
 * 格式指令的名稱、快捷鍵與動作來自 commands.ts 的共用清單（命令面板也用同一份），這裡只配上圖示。
 */
import { t } from '../i18n';
import { startCompletion } from '@codemirror/autocomplete';
import { indentLess, indentMore, redo, undo } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import {
  Bold,
  Brackets,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  Italic,
  Link,
  List,
  ListChecks,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  MessageSquareText,
  Minus,
  Redo2,
  SquareCode,
  Strikethrough,
  Table,
  TextQuote,
  Undo2,
} from '@lucide/svelte';
import type { Component } from 'svelte';
import { insertWikilink, runFormat } from '../editor/format';
import { formatTool } from './commands';
import HeadingMoreIcon from './HeadingMoreIcon.svelte';

export interface Tool {
  label: string;
  shortcut?: string;
  icon: Component;
  run: (view: EditorView) => boolean;
  /** 有這個欄位的按鈕不直接執行，點了展開下拉選單（Hn：H4～H6） */
  menu?: readonly Tool[];
}

const format = (id: string, icon: Component): Tool => {
  const { label, shortcut, command } = formatTool(id);
  return { label, ...(shortcut ? { shortcut } : {}), icon, run: (target) => runFormat(target, command) };
};

/** 復原、重做、縮排：選字中不動作（避免打斷中文輸入法）；唯讀時 CodeMirror 自己會擋 */
const whenIdle = (command: (view: EditorView) => boolean) => (target: EditorView) => !target.composing && command(target);

/** 插入 `[[]]` 後接著列出筆記（和自己打 `[[` 一樣） */
const wikilink = (target: EditorView) => {
  const empty = target.state.selection.main.empty;
  const done = runFormat(target, insertWikilink);
  if (done && empty) startCompletion(target);
  return done;
};

/** 代號要和 toolbar-layout.ts 的 TOOL_IDS 一致 */
export const TOOLS: Readonly<Record<string, Tool>> = {
  undo: { label: t('復原'), shortcut: 'Ctrl+Z', icon: Undo2, run: whenIdle(undo) },
  redo: { label: t('重做'), shortcut: 'Ctrl+Shift+Z', icon: Redo2, run: whenIdle(redo) },
  'heading-1': format('heading-1', Heading1),
  'heading-2': format('heading-2', Heading2),
  'heading-3': format('heading-3', Heading3),
  'heading-more': {
    label: t('更多標題（H4～H6）'),
    icon: HeadingMoreIcon,
    run: () => false,
    menu: [format('heading-4', Heading4), format('heading-5', Heading5), format('heading-6', Heading6)],
  },
  bold: format('bold', Bold),
  italic: format('italic', Italic),
  strikethrough: format('strikethrough', Strikethrough),
  highlight: format('highlight', Highlighter),
  'inline-code': format('inline-code', Code),
  link: format('link', Link),
  'bullet-list': format('bullet-list', List),
  'ordered-list': format('ordered-list', ListOrdered),
  'task-list': format('task-list', ListChecks),
  quote: format('quote', TextQuote),
  callout: format('callout', MessageSquareText),
  'code-block': format('code-block', SquareCode),
  table: format('table', Table),
  'horizontal-rule': format('horizontal-rule', Minus),
  outdent: { label: t('取消縮排'), shortcut: 'Shift+Tab', icon: ListIndentDecrease, run: whenIdle(indentLess) },
  indent: { label: t('縮排'), shortcut: 'Tab', icon: ListIndentIncrease, run: whenIdle(indentMore) },
  wikilink: { label: t('內部連結 [[ ]]'), icon: Brackets, run: wikilink },
};

/** 取出一組代號對應的按鈕；不認得的代號略過（版面資料已經整理過，這裡只是保險） */
export function toolsFor(ids: readonly string[]): (Tool & { id: string })[] {
  return ids.flatMap((id) => {
    const tool = TOOLS[id];
    return tool ? [{ ...tool, id }] : [];
  });
}
