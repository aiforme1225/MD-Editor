import { describe, expect, it } from 'vitest';
import { checkFileName, findDuplicate, normalizeName } from '../../src/vault/filename';

describe('檔名規則（S-17）', () => {
  it('一般檔名可以用', () => {
    expect(checkFileName('讀書筆記 2026.md')).toBeNull();
  });

  it.each(['a\\b', 'a/b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 'a#b', 'a^b', 'a[b', 'a]b'])(
    '禁止的字元：%s',
    (name) => {
      expect(checkFileName(`${name}.md`)?.kind).toBe('forbidden-char');
    },
  );

  it('不能以 . 開頭、不能以空白或 . 結尾', () => {
    expect(checkFileName('.hidden.md')?.kind).toBe('leading-dot');
    expect(checkFileName('筆記 ')?.kind).toBe('trailing');
    expect(checkFileName('筆記.')?.kind).toBe('trailing');
  });

  it('Windows 保留名稱（不分大小寫、含副檔名）', () => {
    expect(checkFileName('CON.md')?.kind).toBe('reserved');
    expect(checkFileName('nul.md')?.kind).toBe('reserved');
    expect(checkFileName('com1.md')?.kind).toBe('reserved');
    expect(checkFileName('console.md')).toBeNull();
  });

  it('空白與太長', () => {
    expect(checkFileName('  ')?.kind).toBe('empty');
    expect(checkFileName(`${'中'.repeat(90)}.md`)?.kind).toBe('too-long');
  });
});

describe('同名檢查（S-18、S-19、S-20）', () => {
  it('完全相同', () => {
    expect(findDuplicate('筆記.md', ['筆記.md', '其他.md'])).toBe('筆記.md');
  });

  it('只差大小寫也算重複', () => {
    expect(findDuplicate('note.md', ['Note.md'])).toBe('Note.md');
  });

  it('NFC 與 NFD 寫法也算重複', () => {
    const nfd = 'café.md'.normalize('NFD');
    expect(findDuplicate('café.md', [nfd])).toBe(nfd);
  });

  it('新檔名用 NFC', () => {
    expect(normalizeName('café'.normalize('NFD'))).toBe('café'.normalize('NFC'));
  });
});
