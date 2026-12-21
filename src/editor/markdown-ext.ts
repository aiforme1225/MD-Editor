/**
 * Markdown 解析設定：GFM（表格、刪除線、待辦、自動連結）＋ Obsidian 語法（規格書 4.7、3.3，定義在 markdown-syntax.ts），
 * 以及程式碼區塊依語言上色（F-SYN-11，語言定義需要時才載入）。
 * 編輯器與測試都用這一份，確保兩邊解讀方式一致。只用來顯示，從不改寫原文（鐵則 S-9）。
 */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { OBSIDIAN_EXTENSIONS } from './markdown-syntax';

export * from './markdown-syntax';

/** 編輯器使用的 Markdown 語言（GFM＋Obsidian 語法＋程式碼區塊上色） */
export function obsidianMarkdown() {
  return markdown({ base: markdownLanguage, codeLanguages: languages, extensions: OBSIDIAN_EXTENSIONS });
}
