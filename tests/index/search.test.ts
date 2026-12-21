import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/index/parse';
import { parseQuery, searchNotes, segments, snippetsOf } from '../../src/index/search';
import type { VaultFile } from '../../src/vault/resolve';

const file = (id: string, path: string): VaultFile => ({
  id,
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  parentId: 'p',
  mimeType: path.endsWith('.md') ? 'text/markdown' : 'image/png',
});

const notes = [
  { file: file('a', '專案/會議紀錄.md'), text: '# 會議\n討論衝突處理的流程\n下次會議再確認 #專案/MD-Editor' },
  { file: file('b', '讀書筆記.md'), text: '原子習慣：每天進步 1%\nAtomic Habits by James Clear' },
  { file: file('c', '日記/2026-10-22.md'), text: '今天處理衝突，順便整理會議\n#日記' },
  { file: file('img', '附件/會議.png'), text: '' },
];
const files = notes.map((note) => note.file);
const contents = new Map(notes.map((note) => [note.file.id, note.text]));
const metas = new Map(notes.map((note) => [note.file.id, { meta: parseNote(note.text) }]));
const search = (input: string) => searchNotes(parseQuery(input), files, contents, metas).map((result) => result.file.id);

describe('搜尋語法（F-UI-6）', () => {
  it('一般文字、完整詞組、tag:、path:', () => {
    expect(parseQuery('會議  "James Clear" tag:#專案 path:日記')).toEqual({
      terms: ['會議', 'james clear'],
      tags: ['專案'],
      paths: ['日記'],
    });
    expect(parseQuery('tag:日記').tags).toEqual(['日記']);
    expect(parseQuery('   ')).toEqual({ terms: [], tags: [], paths: [] });
  });
});

describe('全文搜尋', () => {
  it('中文直接比對字串；每個詞都要出現；不列附件', () => {
    expect(search('衝突').sort()).toEqual(['a', 'c']);
    expect(search('衝突 整理')).toEqual(['c']);
    expect(search('會議').sort()).toEqual(['a', 'c']);
  });

  it('不分大小寫；完整詞組要整串符合', () => {
    expect(search('atomic')).toEqual(['b']);
    expect(search('"james clear"')).toEqual(['b']);
    expect(search('"clear james"')).toEqual([]);
  });

  it('檔名符合的排前面', () => {
    expect(search('會議')[0]).toBe('a');
  });

  it('tag: 包含巢狀標籤；path: 依路徑過濾；可以只用條件不輸入文字', () => {
    expect(search('tag:#專案')).toEqual(['a']);
    expect(search('tag:專案/md-editor')).toEqual(['a']);
    expect(search('tag:日記')).toEqual(['c']);
    expect(search('path:日記 會議')).toEqual(['c']);
    expect(search('path:專案')).toEqual(['a']);
  });
});

describe('符合的片段與反白', () => {
  it('每行一個片段、最多三個；反白位置對得上', () => {
    const snippets = snippetsOf('甲\n這裡有衝突\n乙\n衝突又衝突\n衝突\n衝突', ['衝突']);
    expect(snippets.map((snippet) => snippet.line)).toEqual([1, 3, 4]);
    for (const snippet of snippets) {
      for (const [from, to] of snippet.marks) expect(snippet.text.slice(from, to)).toBe('衝突');
    }
    expect(snippets[1]?.marks).toHaveLength(2);
  });

  it('長的一行截斷並加上省略號，反白仍然正確', () => {
    const line = `${'前'.repeat(80)}關鍵字${'後'.repeat(200)}`;
    const [snippet] = snippetsOf(line, ['關鍵字']);
    expect(snippet?.text.startsWith('…')).toBe(true);
    expect(snippet?.text.endsWith('…')).toBe(true);
    const [from, to] = snippet?.marks[0] ?? [0, 0];
    expect(snippet?.text.slice(from, to)).toBe('關鍵字');
  });

  it('切成文字段落（畫面用文字節點，不用 HTML）', () => {
    const [snippet] = snippetsOf('A <b>衝突</b> B', ['衝突']);
    expect(segments(snippet as never)).toEqual([
      { text: 'A <b>', mark: false },
      { text: '衝突', mark: true },
      { text: '</b> B', mark: false },
    ]);
  });
});

describe('效能（N-PERF-7）', () => {
  it('5,000 篇筆記搜尋在 100ms 內', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      file: file(`n${i}`, `資料夾${i % 20}/筆記${i}.md`),
      text: `# 筆記${i}\n${'這是一段中文內容，會議記錄與待辦事項。'.repeat(20)}\n關鍵${i % 50 === 0 ? '目標' : '其他'}`,
    }));
    const manyFiles = many.map((note) => note.file);
    const manyContents = new Map(many.map((note) => [note.file.id, note.text]));
    const started = performance.now();
    const results = searchNotes(parseQuery('關鍵目標'), manyFiles, manyContents, new Map());
    const elapsed = performance.now() - started;
    expect(results).toHaveLength(100);
    expect(elapsed).toBeLessThan(100);
  });
});

describe('搜尋只替顯示的結果算片段（第 4 批審查）', () => {
  it('符合超過 100 篇：只回傳 100 篇，每篇都有片段', () => {
    const files = Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, path: `n${i}.md`, name: `n${i}.md`, parentId: 'v', mimeType: 'text/markdown' }));
    const contents = new Map(files.map((file) => [file.id, '第一行 會議 紀錄']));
    const results = searchNotes(parseQuery('會議'), files, contents, new Map());
    expect(results).toHaveLength(100);
    expect(results.every((result) => result.snippets.length === 1)).toBe(true);
  });
});
