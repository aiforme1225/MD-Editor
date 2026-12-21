import { describe, expect, it } from 'vitest';
import { newNoteUrl, noteUrl, parseRoute, vaultUrl } from '../../src/ui/routes';

const parse = (url: string) => {
  const u = new URL(url, 'https://example.com');
  return parseRoute(u.pathname, u.search);
};

describe('網址（F-OPEN-7、F-LINK-2、F-LINK-3）', () => {
  it('首頁', () => {
    expect(parse('/')).toEqual({ kind: 'home' });
  });

  it('使用說明', () => {
    expect(parse('/help')).toEqual({ kind: 'help' });
    expect(parse('/help/')).toEqual({ kind: 'help' });
  });

  it('Drive「開啟工具」', () => {
    const state = encodeURIComponent(JSON.stringify({ ids: ['abc'], action: 'open', userId: 'u1' }));
    expect(parse(`/open?state=${state}`)).toMatchObject({ kind: 'note', state: { fileId: 'abc', userId: 'u1' } });
  });

  it('vault 中的筆記：可以再解析回同一篇，含標題', () => {
    const url = noteUrl({ vaultId: 'v1', fileId: 'f1', userId: 'u1', jump: { heading: '第二章', block: null } });
    expect(url).toBe('/v/v1/f/f1?u=u1&h=%E7%AC%AC%E4%BA%8C%E7%AB%A0');
    expect(parse(url)).toEqual({
      kind: 'note',
      state: { action: 'open', fileId: 'f1', userId: 'u1', resourceKey: null },
      vaultId: 'v1',
      jump: { heading: '第二章', block: null, line: null },
    });
  });

  it('反向連結點過來：跳到指定的行（l 參數）', () => {
    const url = noteUrl({ vaultId: 'v1', fileId: 'f1', userId: null, jump: { heading: null, block: null, line: 12 } });
    expect(url).toBe('/v/v1/f/f1?l=12');
    const route = parse(url);
    expect(route.kind === 'note' && route.jump).toEqual({ heading: null, block: null, line: 12 });
    // 不是數字的行號不理會
    const bad = parse('/v/v1/f/f1?l=abc');
    expect(bad.kind === 'note' && bad.jump).toBeNull();
  });

  it('單檔模式', () => {
    expect(noteUrl({ vaultId: null, fileId: 'f1', userId: null, resourceKey: 'k1' })).toBe('/f/f1?k=k1');
    expect(parse('/f/f1?k=k1')).toMatchObject({ kind: 'note', vaultId: null, state: { resourceKey: 'k1' } });
  });

  it('新筆記', () => {
    const url = newNoteUrl({ vaultId: 'v1', name: '新筆記.md', folderId: 'd1', folderPath: '收件匣' }, 'u1');
    expect(parse(url)).toEqual({
      kind: 'new',
      state: { action: 'open', fileId: '', userId: 'u1', resourceKey: null },
      note: { vaultId: 'v1', name: '新筆記.md', folderId: 'd1', folderPath: '收件匣' },
    });
  });

  it('只開 vault（從首頁開啟，F-OPEN-10）', () => {
    const url = vaultUrl('v1', 'me@example.com');
    expect(url).toBe('/v/v1?u=me%40example.com');
    expect(parse(url)).toEqual({
      kind: 'vault',
      state: { action: 'open', fileId: '', userId: 'me@example.com', resourceKey: null },
      vaultId: 'v1',
    });
    expect(parse('/v/a%2Fb').kind).toBe('invalid');
  });

  it('格式不對的網址', () => {
    expect(parse('/v/v1/f/a%2Fb').kind).toBe('invalid');
    expect(parse('/v/v1/new').kind).toBe('invalid');
  });
});
