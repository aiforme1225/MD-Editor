import { describe, expect, it } from 'vitest';
import { joinPath, linkText, resolveLink, type VaultFile } from '../../src/vault/resolve';

const file = (path: string, id = path): VaultFile => ({
  id,
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  parentId: 'p',
  mimeType: path.endsWith('.md') ? 'text/markdown' : 'image/png',
});

const files = [
  file('首頁.md'),
  file('專案/MD-Editor.md'),
  file('專案/筆記.md'),
  file('讀書/筆記.md'),
  file('讀書/深入/筆記.md'),
  file('附件/圖片.png'),
  file('Readme.md'),
];

const resolve = (target: string, from = '首頁.md') => {
  const result = resolveLink(files, target, from);
  return { path: result.file?.path ?? null, ambiguous: result.ambiguous };
};

describe('resolveLink（3.3 節）', () => {
  it('1. 從根目錄的完整路徑（.md 可省略）', () => {
    expect(resolve('專案/MD-Editor')).toEqual({ path: '專案/MD-Editor.md', ambiguous: false });
    expect(resolve('專案/MD-Editor.md').path).toBe('專案/MD-Editor.md');
  });

  it('不分大小寫', () => {
    expect(resolve('readme').path).toBe('Readme.md');
  });

  it('2. 從目前資料夾的相對路徑', () => {
    expect(resolve('深入/筆記', '讀書/目錄.md').path).toBe('讀書/深入/筆記.md');
    expect(resolve('../專案/筆記', '讀書/目錄.md').path).toBe('專案/筆記.md');
  });

  it('3. 檔名只對應到一個檔案', () => {
    expect(resolve('MD-Editor')).toEqual({ path: '專案/MD-Editor.md', ambiguous: false });
    expect(resolve('圖片.png').path).toBe('附件/圖片.png');
  });

  it('4. 多個同名：路徑結尾符合優先', () => {
    expect(resolve('深入/筆記')).toEqual({ path: '讀書/深入/筆記.md', ambiguous: true });
  });

  it('同資料夾有同名檔案：第 2 步就找到，不算有歧義', () => {
    expect(resolve('筆記', '讀書/深入/目錄.md')).toEqual({ path: '讀書/深入/筆記.md', ambiguous: false });
  });

  it('4. 多個同名、都不在同資料夾：路徑最短', () => {
    expect(resolve('筆記', '首頁.md')).toEqual({ path: '專案/筆記.md', ambiguous: true });
  });

  it('5. 找不到：未建立的筆記', () => {
    expect(resolve('還沒寫的筆記')).toEqual({ path: null, ambiguous: false });
  });

  it('NFD 寫法的檔名也找得到', () => {
    const nfd = [file('café.md'.normalize('NFD'))];
    expect(resolveLink(nfd, 'café', '首頁.md').file).not.toBeNull();
  });

  it('Markdown 連結先找相對路徑', () => {
    const both = [file('a/筆記.md'), file('筆記.md')];
    expect(resolveLink(both, '筆記.md', 'a/目錄.md', true).file?.path).toBe('a/筆記.md');
    expect(resolveLink(both, '筆記.md', 'a/目錄.md').file?.path).toBe('筆記.md');
  });
});

describe('joinPath', () => {
  it('處理 . 與 ..', () => {
    expect(joinPath('a/b', '../c/./d')).toBe('a/c/d');
    expect(joinPath('', '../x')).toBeNull();
  });
});

describe('linkText（F-LINK-6）', () => {
  const target = files.find((f) => f.path === '專案/MD-Editor.md') as VaultFile;
  const dup = files.find((f) => f.path === '讀書/筆記.md') as VaultFile;

  it('shortest：檔名唯一時只寫檔名，否則寫完整路徑', () => {
    const settings = { newLinkFormat: 'shortest', useMarkdownLinks: false } as const;
    expect(linkText(files, target, '首頁.md', settings)).toBe('[[MD-Editor]]');
    expect(linkText(files, dup, '首頁.md', settings)).toBe('[[讀書/筆記]]');
  });

  it('relative 與 absolute', () => {
    expect(linkText(files, dup, '專案/MD-Editor.md', { newLinkFormat: 'relative', useMarkdownLinks: false })).toBe('[[../讀書/筆記]]');
    expect(linkText(files, target, '讀書/筆記.md', { newLinkFormat: 'absolute', useMarkdownLinks: false })).toBe('[[專案/MD-Editor]]');
  });

  it('Markdown 連結：保留 .md 並做 URL 編碼', () => {
    const spaced = file('我的 筆記.md');
    expect(linkText([spaced], spaced, '首頁.md', { newLinkFormat: 'shortest', useMarkdownLinks: true })).toBe(
      '[我的 筆記](%E6%88%91%E7%9A%84%20%E7%AD%86%E8%A8%98.md)',
    );
  });

  it('附件保留副檔名', () => {
    const image = files.find((f) => f.name === '圖片.png') as VaultFile;
    expect(linkText(files, image, '首頁.md', { newLinkFormat: 'shortest', useMarkdownLinks: false })).toBe('[[圖片.png]]');
  });
});
