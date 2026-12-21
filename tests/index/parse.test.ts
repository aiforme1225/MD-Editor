import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frontmatterList, parseNote, readFrontmatter } from '../../src/index/parse';

const VAULT = join(import.meta.dirname, '../fixtures/vault');
const fixture = (path: string) => readFileSync(join(VAULT, path), 'utf8');

describe('parseNote：筆記的連結、標題、標籤、區塊 ID、別名', () => {
  it('雙向連結、嵌入、Markdown 連結（含標題、區塊、別名、URL 編碼），外部網址不算', () => {
    const meta = parseNote(
      [
        '[[筆記A]] 與 [[資料夾/筆記B#第二章|顯示]]',
        '![[圖片.png]] [[#本篇標題]] [[筆記C#^abc]]',
        '[文字](%E7%AD%86%E8%A8%98D.md#標題) [網站](https://example.com) <https://a.b>',
        '![圖](附件/圖.png)',
      ].join('\n'),
    );
    // 所在行的文字（反向連結顯示用）另外檢查
    expect(meta.links[0]?.context).toBe('[[筆記A]] 與 [[資料夾/筆記B#第二章|顯示]]');
    expect(meta.links.map(({ context: _context, ...link }) => link)).toEqual([
      { path: '筆記A', heading: null, block: null, embed: false, markdown: false, line: 0 },
      { path: '資料夾/筆記B', heading: '第二章', block: null, embed: false, markdown: false, line: 0 },
      { path: '圖片.png', heading: null, block: null, embed: true, markdown: false, line: 1 },
      { path: '', heading: '本篇標題', block: null, embed: false, markdown: false, line: 1 },
      { path: '筆記C', heading: null, block: 'abc', embed: false, markdown: false, line: 1 },
      { path: '筆記D.md', heading: '標題', block: null, embed: false, markdown: true, line: 2 },
      { path: '附件/圖.png', heading: null, block: null, embed: true, markdown: true, line: 3 },
    ]);
  });

  it('程式碼區塊、行內程式碼、註解裡的連結與區塊 ID 不算', () => {
    const meta = parseNote('```\n[[不是連結]] ^not-block\n```\n`[[也不是]]` %%[[註解]]%%\n真的 ^real\n');
    expect(meta.links).toEqual([]);
    expect(meta.blocks).toEqual(['real']);
  });

  it('標題（ATX、Setext）與行號；frontmatter 之後的行號從檔案開頭算', () => {
    const meta = parseNote('---\ntitle: x\n---\n# 一 #\n\n## 二\n\n三\n===\n');
    expect(meta.headings).toEqual([
      { level: 1, text: '一', line: 3 },
      { level: 2, text: '二', line: 5 },
      { level: 1, text: '三', line: 7 },
    ]);
  });

  it('標籤：內文與 frontmatter 都算、不重複、不含 #；#123 不是標籤', () => {
    const meta = parseNote('---\ntags: [讀書, "#專案/MD-Editor"]\n---\n#讀書 #新標籤 #123\n');
    expect(meta.tags.sort()).toEqual(['專案/MD-Editor', '新標籤', '讀書'].sort());
  });

  it('aliases 與 alias 寫了同一個別名：只留一個（第 5 批審查）', () => {
    expect(parseNote('---\nalias: 會議\naliases: [會議, 開會]\n---\n').aliases).toEqual(['會議', '開會']);
  });

  it('CRLF 換行和 LF 結果相同', () => {
    const text = '---\naliases: [別名]\n---\n# 標題\n[[連結]] ^id\n';
    expect(parseNote(text.replace(/\n/g, '\r\n'))).toEqual(parseNote(text));
  });

  it('測試用 vault 的讀書筆記：frontmatter 的清單標籤、行內註解、區塊 ID', () => {
    const meta = parseNote(fixture('讀書筆記.md'));
    expect(meta.tags).toEqual(expect.arrayContaining(['讀書', '專案/MD-Editor']));
    expect(meta.blocks).toContain('key-point');
    expect(meta.headings.map((heading) => heading.text)).toEqual(expect.arrayContaining(['讀書筆記', '第一章', '第二章']));
  });

  it('測試用 vault 的首頁：各種連結形式都解析得到', () => {
    const meta = parseNote(fixture('首頁.md'));
    expect(meta.links.length).toBeGreaterThan(5);
    expect(meta.links.some((link) => link.embed)).toBe(true);
    expect(meta.links.some((link) => link.markdown)).toBe(true);
  });
});

describe('frontmatter：只讀出 aliases、tags，不使用 YAML 函式庫（鐵則 S-7）', () => {
  it('三種寫法：單一值、行內清單、縮排清單；引號與行內註解', () => {
    expect(frontmatterList('aliases: 十月會議', 'aliases')).toEqual(['十月會議']);
    expect(frontmatterList('aliases: [甲, "乙", \'丙\']', 'aliases')).toEqual(['甲', '乙', '丙']);
    expect(frontmatterList('aliases:\n  - 甲  # 註解\n  - "乙"\nother: 1', 'aliases')).toEqual(['甲', '乙']);
    expect(frontmatterList('tags: a, b', 'tags')).toEqual(['a', 'b']);
    expect(frontmatterList('title: x', 'aliases')).toEqual([]);
  });

  it('alias（單數）也算別名', () => {
    expect(parseNote('---\nalias: 舊名\n---\n').aliases).toEqual(['舊名']);
  });

  it('沒有結束的 --- 就不是 frontmatter；不在第一行的也不是', () => {
    expect(readFrontmatter('---\naliases: [甲]\n內文')).toBeNull();
    expect(readFrontmatter('內文\n---\naliases: [甲]\n---\n')).toBeNull();
    expect(parseNote('---\naliases: [甲]\n內文').aliases).toEqual([]);
  });
});
