import { describe, expect, it } from 'vitest';
import { linkedLines, linkedMentions, unlinkedMentions } from '../../src/index/backlinks';
import { parseNote } from '../../src/index/parse';
import { LinkIndex, type VaultFile } from '../../src/vault/resolve';

const file = (id: string, path: string): VaultFile => ({
  id,
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  parentId: 'p',
  mimeType: 'text/markdown',
});

const notes: { file: VaultFile; text: string }[] = [
  { file: file('meet', '專案/會議.md'), text: '---\naliases: [十月會議]\n---\n# 會議\n內容' },
  { file: file('home', '首頁.md'), text: '看 [[會議]] 的結論\n另一行也有 [[專案/會議|會議紀錄]] 和 [[會議#決議]]\n嵌入 ![[會議]]' },
  { file: file('md', '資料夾/Markdown.md'), text: '[連結](../專案/會議.md)\n' },
  { file: file('other', '其他.md'), text: '提到會議但沒有連結\n也提到十月會議\n[[不相關]] 與 [[會議 備忘]]' },
  { file: file('dup', '另一個/會議.md'), text: '同名的另一篇' },
  { file: file('en', 'Note.md'), text: '' },
  { file: file('en2', 'English.md'), text: 'My Notebook\nthis Note here\n' },
];
const files = notes.map((note) => note.file);
const metas = new Map(notes.map((note) => [note.file.id, { meta: parseNote(note.text) }]));
const contents = new Map(notes.map((note) => [note.file.id, note.text]));
const index = new LinkIndex(files);
const target = files[0] as VaultFile;

describe('已連結的提及（F-LINK-9）', () => {
  it('雙向連結（含別名、標題）、嵌入、Markdown 相對路徑都算；同一行只算一次；依來源筆記分組', () => {
    const groups = linkedMentions(target, files, metas, index);
    expect(groups.map((group) => group.file.id).sort()).toEqual(['home', 'md']);
    const home = groups.find((group) => group.file.id === 'home');
    expect(home?.mentions.map((mention) => mention.line)).toEqual([0, 1, 2]);
    expect(home?.mentions[0]?.context).toBe('看 [[會議]] 的結論');
  });

  it('同名的另一篇不會被算進來（照 Obsidian 規則解析）', () => {
    const other = files.find((item) => item.id === 'dup') as VaultFile;
    expect(linkedMentions(other, files, metas, index)).toEqual([]);
  });
});

describe('未連結的提及', () => {
  it('出現檔名或別名、但那一行沒有連到這篇；連結裡的字不算', () => {
    const groups = unlinkedMentions(target, ['十月會議'], files, contents, linkedLines(linkedMentions(target, files, metas, index)));
    expect(groups.map((group) => group.file.id)).toEqual(['other']);
    expect(groups[0]?.mentions.map((mention) => mention.line)).toEqual([0, 1]);
  });

  it('英數字的名稱要整個詞符合（Note 不符合 Notebook）', () => {
    const note = files.find((item) => item.id === 'en') as VaultFile;
    const groups = unlinkedMentions(note, [], files, contents, new Map());
    expect(groups.map((group) => group.file.id)).toEqual(['en2']);
    expect(groups[0]?.mentions.map((mention) => mention.line)).toEqual([1]);
  });
});

describe('反向連結的關鍵字反白（比照 Obsidian）', () => {
  /** 把反白的範圍取出文字，方便比對 */
  const marked = (mention: { context: string; marks: [number, number][] } | undefined) =>
    (mention?.marks ?? []).map(([from, to]) => mention?.context.slice(from, to));

  it('已連結的提及：反白整個連到這篇的連結（含別名、標題、嵌入、Markdown 連結），不反白連到別篇的', () => {
    const groups = linkedMentions(target, files, metas, index);
    const home = groups.find((group) => group.file.id === 'home');
    expect(marked(home?.mentions[0])).toEqual(['[[會議]]']);
    expect(marked(home?.mentions[1])).toEqual(['[[專案/會議|會議紀錄]]', '[[會議#決議]]']);
    expect(marked(home?.mentions[2])).toEqual(['![[會議]]']);
    expect(marked(groups.find((group) => group.file.id === 'md')?.mentions[0])).toEqual(['[連結](../專案/會議.md)']);
  });

  it('未連結的提及：反白名稱與別名；英數字要整個詞符合、不分大小寫', () => {
    const groups = unlinkedMentions(target, ['十月會議'], files, contents, linkedLines(linkedMentions(target, files, metas, index)));
    expect(marked(groups[0]?.mentions[0])).toEqual(['會議']);
    expect(marked(groups[0]?.mentions[1])).toEqual(['十月會議']);
    const note = files.find((item) => item.id === 'en') as VaultFile;
    const english = unlinkedMentions(note, [], files, contents, new Map());
    expect(marked(english[0]?.mentions[0])).toEqual(['Note']);
  });
});
