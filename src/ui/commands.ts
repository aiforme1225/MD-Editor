/**
 * 命令面板（Ctrl+P，規格書 F-UI-8）的命令清單與排序。
 * 命令本身（要做什麼）由編輯器主畫面提供；這裡只負責格式指令的清單、排序與「最近用過」。
 * 只整理資料，不碰 Drive。
 */
import { t } from '../i18n';
import type { EditorView } from '@codemirror/view';
import { fuzzyScore } from '../editor/wikilink-complete';
import {
  type FormatCommand,
  insertCallout,
  insertCodeBlock,
  insertHorizontalRule,
  insertLink,
  insertTable,
  runFormat,
  toggleBold,
  toggleBulletList,
  toggleHeading,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleOrderedList,
  toggleQuote,
  toggleStrikethrough,
  toggleTaskList,
} from '../editor/format';

export interface PaletteCommand {
  id: string;
  name: string;
  /** 顯示的快捷鍵（例如 Ctrl+O） */
  shortcut?: string;
  run: () => void;
}

/**
 * 格式指令的唯一清單：格式工具列（Toolbar.svelte，加上圖示）與命令面板（formatCommands）都從這裡取，
 * 名稱、快捷鍵只寫一次。快捷鍵要和快捷鍵一覽（shortcuts.ts）一致，tests/ui/commands.test.ts 會檢查。
 * id 也是命令面板「最近用過」記住的代號（format:<id>），不要改。
 */
export interface FormatTool {
  id: string;
  /** 工具列上的名稱 */
  label: string;
  /** format＝套用格式（命令面板顯示「格式：…」）、insert＝插入內容（顯示「插入…」） */
  kind: 'format' | 'insert';
  command: FormatCommand;
  shortcut?: string;
}

export const FORMAT_TOOLS: readonly FormatTool[] = [
  { id: 'heading-1', label: t('標題 1'), kind: 'format', command: toggleHeading(1) },
  { id: 'heading-2', label: t('標題 2'), kind: 'format', command: toggleHeading(2) },
  { id: 'heading-3', label: t('標題 3'), kind: 'format', command: toggleHeading(3) },
  { id: 'heading-4', label: t('標題 4'), kind: 'format', command: toggleHeading(4) },
  { id: 'heading-5', label: t('標題 5'), kind: 'format', command: toggleHeading(5) },
  { id: 'heading-6', label: t('標題 6'), kind: 'format', command: toggleHeading(6) },
  { id: 'bold', label: t('粗體'), kind: 'format', command: toggleBold, shortcut: 'Ctrl+B' },
  { id: 'italic', label: t('斜體'), kind: 'format', command: toggleItalic, shortcut: 'Ctrl+I' },
  { id: 'strikethrough', label: t('刪除線'), kind: 'format', command: toggleStrikethrough },
  { id: 'highlight', label: t('螢光標記'), kind: 'format', command: toggleHighlight },
  { id: 'inline-code', label: t('行內程式碼'), kind: 'format', command: toggleInlineCode },
  { id: 'link', label: t('連結'), kind: 'insert', command: insertLink, shortcut: 'Ctrl+K' },
  { id: 'bullet-list', label: t('項目清單'), kind: 'format', command: toggleBulletList },
  { id: 'ordered-list', label: t('編號清單'), kind: 'format', command: toggleOrderedList },
  { id: 'task-list', label: t('待辦事項'), kind: 'format', command: toggleTaskList },
  { id: 'quote', label: t('引用'), kind: 'format', command: toggleQuote },
  { id: 'callout', label: 'Callout', kind: 'insert', command: insertCallout },
  { id: 'code-block', label: t('程式碼區塊'), kind: 'insert', command: insertCodeBlock },
  { id: 'table', label: t('表格'), kind: 'insert', command: insertTable },
  { id: 'horizontal-rule', label: t('分隔線'), kind: 'insert', command: insertHorizontalRule },
];

/** 依 id 取出格式指令（工具列用）；id 打錯時直接丟出錯誤，開發時就會發現 */
export function formatTool(id: string): FormatTool {
  const tool = FORMAT_TOOLS.find((item) => item.id === id);
  if (!tool) throw new Error(t('沒有格式指令 {0}', id));
  return tool;
}

/** 命令面板上的名稱：「格式：粗體」「插入表格」「插入 Callout」（英文前面空一格） */
export function paletteName(tool: Pick<FormatTool, 'label' | 'kind'>): string {
  if (tool.kind === 'format') return t('格式：{0}', tool.label);
  return /^[A-Za-z]/.test(tool.label) ? t('插入 {0}', tool.label) : t('插入{0}', tool.label);
}

/** 和格式工具列相同的格式指令（唯讀時不列出） */
export function formatCommands(getView: () => EditorView | null): PaletteCommand[] {
  return FORMAT_TOOLS.map((tool) => ({
    id: `format:${tool.id}`,
    name: paletteName(tool),
    ...(tool.shortcut ? { shortcut: tool.shortcut } : {}),
    run: () => {
      const view = getView();
      if (!view) return;
      runFormat(view, tool.command);
      view.focus();
    },
  }));
}

/** 排序：沒有輸入時最近用過的在前面，其餘照原本的順序；有輸入時依模糊比對分數（最近用過的加分） */
export function rankCommands(commands: readonly PaletteCommand[], recent: readonly string[], query: string): PaletteCommand[] {
  const recency = new Map(recent.map((id, index) => [id, recent.length - index]));
  if (query.trim() === '') {
    const used = recent.map((id) => commands.find((command) => command.id === id)).filter((command): command is PaletteCommand => !!command);
    return [...used, ...commands.filter((command) => !recency.has(command.id))];
  }
  return commands
    .map((command) => ({ command, score: fuzzyScore(query, command.name) }))
    .filter((entry): entry is { command: PaletteCommand; score: number } => entry.score !== null)
    .map((entry) => ({ ...entry, score: entry.score + (recency.get(entry.command.id) ?? 0) * 5 }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.command);
}
