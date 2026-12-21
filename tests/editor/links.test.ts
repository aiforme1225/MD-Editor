import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { isExternalUrl, linkAt, parseMarkdownPath, parseWikiLink } from '../../src/editor/links';
import { obsidianMarkdown } from '../../src/editor/markdown-ext';

describe('parseWikiLink（3.3 節）', () => {
  it('各種寫法', () => {
    expect(parseWikiLink('筆記')).toMatchObject({ path: '筆記', heading: null, block: null, alias: null });
    expect(parseWikiLink('資料夾/筆記.md')).toMatchObject({ path: '資料夾/筆記.md' });
    expect(parseWikiLink('筆記#標題')).toMatchObject({ path: '筆記', heading: '標題' });
    expect(parseWikiLink('筆記#^abc123')).toMatchObject({ path: '筆記', block: 'abc123' });
    expect(parseWikiLink('筆記|顯示文字')).toMatchObject({ path: '筆記', alias: '顯示文字', displayFrom: 3 });
    expect(parseWikiLink('#同一篇的標題')).toMatchObject({ path: '', heading: '同一篇的標題' });
  });
});

describe('parseMarkdownPath', () => {
  it('URL 解碼並拆出標題', () => {
    expect(parseMarkdownPath('我的%20筆記.md#第二章')).toMatchObject({ path: '我的 筆記.md', heading: '第二章' });
    expect(parseMarkdownPath('<有空白 的.md>')).toMatchObject({ path: '有空白 的.md' });
  });
});

describe('isExternalUrl', () => {
  it('只有 http、https、mailto、www 開頭是外部網址', () => {
    expect(isExternalUrl('https://example.com')).toBe(true);
    expect(isExternalUrl('mailto:a@b.c')).toBe(true);
    expect(isExternalUrl('www.example.com')).toBe(true);
    expect(isExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isExternalUrl('筆記.md')).toBe(false);
  });
});

describe('linkAt：Ctrl＋點擊的目標', () => {
  const at = (doc: string, needle: string) => {
    const state = EditorState.create({ doc, extensions: [obsidianMarkdown()] });
    ensureSyntaxTree(state, doc.length, 5000);
    return linkAt(state, doc.indexOf(needle));
  };

  it('標籤：Ctrl＋點擊搜尋這個標籤（F-SYN-3）', () => {
    expect(at('讀到 #專案/MD-Editor 的部分', 'MD-Editor')).toEqual({ kind: 'tag', tag: '專案/MD-Editor' });
  });

  it('雙向連結', () => {
    expect(at('看 [[筆記#標題|別名]] 吧', '別名')).toMatchObject({ kind: 'note', target: { path: '筆記', heading: '標題' } });
  });

  it('Markdown 連結：外部網址與筆記', () => {
    expect(at('[官網](https://example.com)', '官網')).toEqual({ kind: 'external', url: 'https://example.com' });
    expect(at('[筆記](a%20b.md)', '筆記')).toMatchObject({ kind: 'note', target: { path: 'a b.md' } });
  });

  it('文字中的網址', () => {
    expect(at('請看 https://example.com/x 這裡', 'example')).toEqual({ kind: 'external', url: 'https://example.com/x' });
  });

  it('不是連結', () => {
    expect(at('一般文字', '文字')).toBeNull();
  });
});
