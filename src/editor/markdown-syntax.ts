/**
 * Obsidian 語法的 Lezer 擴充（規格書 4.7、3.3）：螢光 `==文字==`、標籤 `#標籤`、註解 `%%註解%%`、
 * 雙向連結 `[[筆記]]` 與嵌入 `![[筆記]]`。
 * 這個檔案只依賴 Lezer（沒有 CodeMirror 的畫面元件），編輯器（markdown-ext.ts）和 vault 索引的 Web Worker
 * （index/parse.ts）共用同一份，確保兩邊解讀方式一致。只用來解析，從不改寫原文（鐵則 S-9）。
 */
import { tags } from '@lezer/highlight';
import type { MarkdownConfig } from '@lezer/markdown';

const PUNCTUATION = /[\p{P}\p{S}]/u;
const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

/** Obsidian 的螢光標記 `==文字==`，比照 GFM 刪除線 `~~` 的規則解析 */
export const Highlight: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight', style: { 'Highlight/...': tags.special(tags.content) } },
    { name: 'HighlightMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        // '=' 是 61：剛好兩個 '='，第三個不是 '='
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        const sBefore = /\s|^$/.test(before);
        const sAfter = /\s|^$/.test(after);
        const pBefore = PUNCTUATION.test(before);
        const pAfter = PUNCTUATION.test(after);
        return cx.addDelimiter(
          HighlightDelim,
          pos,
          pos + 2,
          !sAfter && (!pAfter || sBefore || pBefore),
          !sBefore && (!pBefore || sAfter || pAfter),
        );
      },
      after: 'Emphasis',
    },
  ],
};

/** 標籤可以用的字元：文字、數字、底線、連字號、斜線（巢狀標籤） */
const TAG_CHAR = /[\p{L}\p{N}\p{M}_\-/]/u;

/**
 * Obsidian 標籤 `#讀書`、`#專案/MD-Editor`（F-SYN-3）：`#` 前面是行首或空白，
 * 至少要有一個不是數字的字元（`#123` 不是標籤）。
 */
export const Tag: MarkdownConfig = {
  defineNodes: [{ name: 'Tag', style: tags.labelName }],
  parseInline: [
    {
      name: 'Tag',
      parse(cx, next, pos) {
        if (next !== 35) return -1;
        if (pos > cx.offset && !/\s/.test(cx.slice(pos - 1, pos))) return -1;
        let end = pos + 1;
        while (end < cx.end && TAG_CHAR.test(cx.slice(end, end + 1))) end++;
        const body = cx.slice(pos + 1, end);
        if (body === '' || /^[\d/_-]+$/.test(body)) return -1;
        return cx.addElement(cx.elt('Tag', pos, end));
      },
      after: 'Emphasis',
    },
  ],
};

/** 註解 `%%註解%%`（F-SYN-7）：同一行的是行內註解，`%%` 開頭沒有在同一行結束的是跨行註解，到下一個 `%%` 為止 */
export const Comment: MarkdownConfig = {
  defineNodes: [
    { name: 'Comment', style: tags.comment },
    { name: 'CommentBlock', block: true, style: tags.comment },
  ],
  parseInline: [
    {
      name: 'Comment',
      parse(cx, next, pos) {
        if (next !== 37 || cx.char(pos + 1) !== 37) return -1;
        const close = cx.slice(pos + 2, cx.end).indexOf('%%');
        if (close < 0) return -1;
        return cx.addElement(cx.elt('Comment', pos, pos + 2 + close + 2));
      },
      before: 'Emphasis',
    },
  ],
  parseBlock: [
    {
      name: 'CommentBlock',
      parse(cx, line) {
        const text = line.text.slice(line.pos);
        if (!text.startsWith('%%') || text.slice(2).includes('%%')) return false;
        const start = cx.lineStart + line.pos;
        while (cx.nextLine()) {
          if (line.text.includes('%%')) {
            const end = cx.lineStart + line.text.length;
            cx.nextLine();
            cx.addElement(cx.elt('CommentBlock', start, end));
            return true;
          }
        }
        // 沒有結尾的 `%%`：比照 Obsidian，到檔案結尾都是註解
        cx.addElement(cx.elt('CommentBlock', start, cx.prevLineEnd()));
        return true;
      },
      before: 'FencedCode',
    },
  ],
};

/**
 * 雙向連結 `[[筆記]]`、`[[筆記|顯示文字]]`、`[[筆記#標題]]` 與嵌入 `![[圖片.png]]`（3.3 節、F-LINK-1）。
 * 只解析範圍，目標的拆解見 links.ts。
 */
export const WikiLink: MarkdownConfig = {
  defineNodes: [
    { name: 'WikiLink', style: tags.link },
    { name: 'Embed', style: tags.link },
    { name: 'WikiLinkMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'WikiLink',
      parse(cx, next, pos) {
        const embed = next === 33 && cx.char(pos + 1) === 91 && cx.char(pos + 2) === 91;
        if (!embed && !(next === 91 && cx.char(pos + 1) === 91)) return -1;
        const open = pos + (embed ? 3 : 2);
        const close = cx.slice(open, cx.end).indexOf(']]');
        if (close <= 0) return -1;
        const end = open + close + 2;
        if (cx.slice(open, open + close).includes('[[')) return -1;
        return cx.addElement(
          cx.elt(embed ? 'Embed' : 'WikiLink', pos, end, [
            cx.elt('WikiLinkMark', pos, open),
            cx.elt('WikiLinkMark', end - 2, end),
          ]),
        );
      },
      before: 'Link',
    },
  ],
};

export const OBSIDIAN_EXTENSIONS = [Highlight, Tag, Comment, WikiLink];
