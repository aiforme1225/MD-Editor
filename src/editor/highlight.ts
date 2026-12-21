/**
 * 語法上色（規格書 F-ED-3 原始碼模式保留語法上色、F-SYN-11 程式碼區塊上色）。
 * 顏色一律用 theme.css 的變數，深淺主題自動切換。
 */
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const style = HighlightStyle.define([
  // Markdown
  { tag: t.heading, fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--text-accent)' },
  { tag: t.labelName, color: 'var(--text-accent)' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: 'var(--text-muted)' },
  { tag: t.monospace, fontFamily: 'var(--font-monospace)', fontSize: '0.9em' },
  // 程式碼
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: 'var(--code-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--code-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--code-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--code-comment)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--code-function)' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--code-type)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--code-function)' },
  { tag: t.tagName, color: 'var(--code-keyword)' },
]);

export const markdownHighlighting = syntaxHighlighting(style);
