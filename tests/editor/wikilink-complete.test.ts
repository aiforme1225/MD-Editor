import { describe, expect, it } from 'vitest';
import { aliasLinkText, fuzzyScore, rankAliases, rankFiles } from '../../src/editor/wikilink-complete';
import type { VaultFile } from '../../src/vault/resolve';

const file = (path: string): VaultFile => ({
  id: path,
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  parentId: 'p',
  mimeType: path.endsWith('.md') ? 'text/markdown' : 'image/png',
});

describe('fuzzyScore（F-LINK-4）', () => {
  it('中文逐字比對：字依序出現就符合', () => {
    expect(fuzzyScore('讀筆', '讀書筆記')).not.toBeNull();
    expect(fuzzyScore('筆讀', '讀書筆記')).toBeNull();
  });

  it('開頭符合 > 包含 > 依序出現', () => {
    const prefix = fuzzyScore('讀書', '讀書筆記') ?? 0;
    const contains = fuzzyScore('筆記', '讀書筆記') ?? 0;
    const scattered = fuzzyScore('讀記', '讀書筆記') ?? 0;
    expect(prefix).toBeGreaterThan(contains);
    expect(contains).toBeGreaterThan(scattered);
  });

  it('不分大小寫', () => {
    expect(fuzzyScore('md', 'MD-Editor')).not.toBeNull();
  });
});

describe('rankFiles', () => {
  const files = [file('專案/MD-Editor.md'), file('讀書/讀書筆記.md'), file('附件/讀書.png'), file('其他.md')];

  it('依符合程度排序，筆記排在附件前面', () => {
    expect(rankFiles(files, '讀書').map((f) => f.path)).toEqual(['讀書/讀書筆記.md', '附件/讀書.png']);
  });

  it('也比對路徑', () => {
    expect(rankFiles(files, '專案').map((f) => f.path)).toEqual(['專案/MD-Editor.md']);
  });

  it('還沒輸入：全部列出', () => {
    expect(rankFiles(files, '')).toHaveLength(4);
  });
});

describe('別名（frontmatter 的 aliases）', () => {
  const meeting = file('專案/會議.md');
  const aliases = [
    { file: meeting, alias: '十月會議' },
    { file: meeting, alias: 'Meeting' },
  ];

  it('有輸入文字才列出符合的別名', () => {
    expect(rankAliases(aliases, '')).toEqual([]);
    expect(rankAliases(aliases, '十月').map((item) => item.alias)).toEqual(['十月會議']);
    expect(rankAliases(aliases, 'meet').map((item) => item.alias)).toEqual(['Meeting']);
  });

  it('雙向連結加上 |別名；Markdown 連結把顯示文字換成別名', () => {
    expect(aliasLinkText('[[專案/會議]]', '十月會議')).toBe('[[專案/會議|十月會議]]');
    expect(aliasLinkText('[會議](%E5%B0%88%E6%A1%88/%E6%9C%83%E8%AD%B0.md)', '十月會議')).toBe(
      '[十月會議](%E5%B0%88%E6%A1%88/%E6%9C%83%E8%AD%B0.md)',
    );
  });
});
