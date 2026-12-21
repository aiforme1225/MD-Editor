/**
 * 把一段行內 Markdown（例如表格儲存格）畫成 DOM：粗體、斜體、刪除線、螢光、行內程式碼、連結、標籤。
 * 用和編輯器相同的解析器；只建立元素與文字節點，不使用 innerHTML，不會執行任何 HTML。
 */
import type { SyntaxNode } from '@lezer/common';
import { parseWikiLink } from './links';
import { obsidianMarkdown } from './markdown-ext';

const parser = obsidianMarkdown().language.parser;

const ELEMENT: Record<string, { tag: string; className?: string }> = {
  StrongEmphasis: { tag: 'strong' },
  Emphasis: { tag: 'em' },
  Strikethrough: { tag: 's' },
  Highlight: { tag: 'mark', className: 'cm-lp-highlight' },
  InlineCode: { tag: 'code', className: 'cm-lp-code' },
  Tag: { tag: 'span', className: 'cm-lp-tag' },
  Comment: { tag: 'span', className: 'cm-lp-comment' },
  URL: { tag: 'span', className: 'cm-lp-link' },
};
/** 不顯示的語法符號 */
const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'HighlightMark', 'CodeMark', 'LinkMark', 'WikiLinkMark']);

export function renderInline(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const top = parser.parse(text).topNode.firstChild;
  // 不是單純一段文字（例如被當成清單或標題）：照原文顯示
  if (!top || top.name !== 'Paragraph' || top.nextSibling || top.from !== 0 || top.to !== text.length) {
    fragment.append(text);
    return fragment;
  }
  appendChildren(fragment, top, top.from, top.to, text);
  return fragment;
}

/** 依序加入 [from, to) 之間的子節點與它們之間的文字 */
function appendChildren(parent: Node, node: SyntaxNode, from: number, to: number, text: string): void {
  let pos = from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.from > pos) parent.appendChild(document.createTextNode(text.slice(pos, child.from)));
    appendNode(parent, child, text);
    pos = child.to;
  }
  if (to > pos) parent.appendChild(document.createTextNode(text.slice(pos, to)));
}

function appendNode(parent: Node, node: SyntaxNode, text: string): void {
  if (MARKS.has(node.name)) return;
  if (node.name === 'WikiLink' || node.name === 'Embed') {
    const inner = text.slice(node.from + (node.name === 'Embed' ? 3 : 2), node.to - 2);
    const parts = parseWikiLink(inner);
    const span = document.createElement('span');
    span.className = 'cm-lp-link';
    span.textContent = parts.alias ?? inner.split('|')[0] ?? inner;
    parent.appendChild(span);
    return;
  }
  if (node.name === 'Link') {
    const span = document.createElement('span');
    span.className = 'cm-lp-link';
    const marks = node.getChildren('LinkMark');
    const open = marks[0];
    const close = marks[1];
    span.textContent = open && close ? text.slice(open.to, close.from) : text.slice(node.from, node.to);
    parent.appendChild(span);
    return;
  }
  const element = ELEMENT[node.name];
  if (!element) {
    // 其他節點（例如網址、跳脫字元）照原文
    if (node.firstChild) appendChildren(parent, node, node.from, node.to, text);
    else parent.appendChild(document.createTextNode(text.slice(node.from, node.to)));
    return;
  }
  const el = document.createElement(element.tag);
  if (element.className) el.className = element.className;
  appendChildren(el, node, node.from, node.to, text);
  parent.appendChild(el);
}
