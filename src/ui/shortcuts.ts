/**
 * 快捷鍵一覽（Ctrl+/）的資料：分組列出 App 的快捷鍵，內容和規格書附錄 C 一致。
 * 一覽視窗（ShortcutsDialog.svelte）與歡迎畫面的常用快捷鍵都從這裡取，改快捷鍵時只要改這一份。
 * 只整理資料，不碰 Drive。
 */

import { t } from '../i18n';

export interface Shortcut {
  /** 按鍵，每個元素是一顆鍵（例如 ['Ctrl', 'O']）；有兩種按法時用 alt 再列一組 */
  keys: string[];
  /** 另一種按法（例如 Ctrl+F／Ctrl+H） */
  alt?: string[];
  /** 做什麼 */
  label: string;
}

export interface ShortcutGroup {
  title: string;
  items: Shortcut[];
}

/** 打開快捷鍵一覽的快捷鍵（顯示用） */
export const SHORTCUTS_KEY = 'Ctrl+/';

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: t('開啟與搜尋'),
    items: [
      { keys: ['Ctrl', 'O'], label: t('快速切換：用名稱開啟筆記') },
      { keys: ['Ctrl', 'P'], label: t('命令面板：找所有功能') },
      { keys: ['Ctrl', 'Shift', 'F'], label: t('全文搜尋整個 vault') },
      { keys: ['Ctrl', 'F'], alt: ['Ctrl', 'H'], label: t('在這篇筆記中搜尋與取代') },
      { keys: ['Ctrl', t('點連結')], label: t('開啟連結（開在新分頁）；點標籤搜尋該標籤') },
      { keys: ['Alt', '←'], alt: ['Alt', '→'], label: t('上一篇／下一篇（瀏覽記錄）') },
    ],
  },
  {
    title: t('編輯'),
    items: [
      { keys: ['Ctrl', 'S'], label: t('立即存回 Drive（平常會自動儲存）') },
      { keys: ['Ctrl', 'B'], alt: ['Ctrl', 'I'], label: t('粗體／斜體') },
      { keys: ['Ctrl', 'K'], label: t('插入連結') },
      { keys: ['Ctrl', 'Enter'], label: t('切換待辦勾選') },
      { keys: ['Ctrl', 'Z'], alt: ['Ctrl', 'Shift', 'Z'], label: t('復原／重做') },
      { keys: ['[', '['], label: t('連結到其他筆記（輸入名稱自動完成）') },
    ],
  },
  {
    title: t('檢視'),
    items: [
      { keys: ['Ctrl', 'E'], label: t('切換即時預覽與原始碼模式') },
      { keys: ['Ctrl', 'Shift', 'E'], label: t('切換閱讀模式') },
      { keys: ['Ctrl', '\\'], label: t('收合或展開左側欄') },
      { keys: ['Ctrl', 'Alt', 'F'], label: t('專注模式：只顯示筆記（再按一次回來）') },
      { keys: ['Ctrl', '/'], label: t('顯示這份快捷鍵一覽') },
    ],
  },
  {
    title: t('分頁'),
    items: [
      { keys: ['Ctrl', 'Alt', '→'], alt: ['Ctrl', 'Alt', '←'], label: t('下一個／上一個分頁') },
      { keys: ['Ctrl', 'Alt', 'W'], label: t('關閉分頁（瀏覽器保留了 Ctrl+W）') },
    ],
  },
];

/** 歡迎畫面列出的常用快捷鍵（依序顯示；最後一項告訴使用者怎麼看全部） */
export const WELCOME_SHORTCUTS: readonly Shortcut[] = [
  { keys: ['Ctrl', 'O'], label: t('快速開啟筆記') },
  { keys: ['Ctrl', 'P'], label: t('命令面板') },
  { keys: ['Ctrl', 'Shift', 'F'], label: t('全文搜尋') },
  { keys: ['Ctrl', '/'], label: t('所有快捷鍵') },
];

/** Ctrl+/ 打開一覽；Ctrl+?（Shift+/）也算，鍵盤配置不同時比較好按 */
export function isShortcutsKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && (event.key === '/' || event.key === '?');
}
