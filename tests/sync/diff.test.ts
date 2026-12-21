import { describe, expect, it } from 'vitest';
import { diffLines, mergeHunks, mergeWithOrigins, minimalChange } from '../../src/sync/diff';

describe('diffLines（F-CONF-6）', () => {
  it('完全相同：只有一個相同段落', () => {
    expect(diffLines('a\nb', 'a\nb')).toEqual([{ kind: 'same', lines: ['a', 'b'] }]);
  });

  it('中間一行不同', () => {
    expect(diffLines('a\n我的\nc', 'a\n遠端\nc')).toEqual([
      { kind: 'same', lines: ['a'] },
      { kind: 'change', mine: ['我的'], theirs: ['遠端'] },
      { kind: 'same', lines: ['c'] },
    ]);
  });

  it('只有一邊新增的行', () => {
    expect(diffLines('a\nc', 'a\nb\nc')).toEqual([
      { kind: 'same', lines: ['a'] },
      { kind: 'change', mine: [], theirs: ['b'] },
      { kind: 'same', lines: ['c'] },
    ]);
  });

  it('兩處分開的不同之處，中間相同的行對齊', () => {
    const hunks = diffLines('1\nx\n3\n4\ny\n6', '1\nX\n3\n4\nY\n6');
    expect(hunks.map((h) => h.kind)).toEqual(['same', 'change', 'same', 'change', 'same']);
    expect(hunks[2]).toEqual({ kind: 'same', lines: ['3', '4'] });
  });

  it('移動過的行也能找到共同部分', () => {
    const hunks = diffLines('a\nb\nc\nd', 'b\nc\nd\na');
    expect(hunks).toEqual([
      { kind: 'change', mine: ['a'], theirs: [] },
      { kind: 'same', lines: ['b', 'c', 'd'] },
      { kind: 'change', mine: [], theirs: ['a'] },
    ]);
  });
});

describe('mergeHunks（手動合併）', () => {
  const hunks = diffLines('a\n我的1\nc\n我的2', 'a\n遠端1\nc\n遠端2');

  it('依每一處的選擇組出結果', () => {
    expect(mergeHunks(hunks, ['mine', 'theirs'])).toBe('a\n我的1\nc\n遠端2');
    expect(mergeHunks(hunks, ['both', 'mine'])).toBe('a\n我的1\n遠端1\nc\n我的2');
    // 兩者都要（我的在後）：Drive 上的放上面
    expect(mergeHunks(hunks, ['bothTheirsFirst', 'theirs'])).toBe('a\n遠端1\n我的1\nc\n遠端2');
  });

  it('全部選我的 = 我的版本；全部選遠端 = 遠端版本', () => {
    expect(mergeHunks(hunks, ['mine', 'mine'])).toBe('a\n我的1\nc\n我的2');
    expect(mergeHunks(hunks, ['theirs', 'theirs'])).toBe('a\n遠端1\nc\n遠端2');
  });

  it('保留檔尾換行（最後一個空行也是一行）', () => {
    const withTrailing = diffLines('a\nb\n', 'a\nB\n');
    expect(mergeHunks(withTrailing, ['theirs'])).toBe('a\nB\n');
  });
});

describe('minimalChange（F-CONF-4：載入遠端版本時保留游標）', () => {
  const apply = (before: string, after: string) => {
    const change = minimalChange(before, after);
    return change ? before.slice(0, change.from) + change.insert + before.slice(change.to) : before;
  };

  it('只取代中間不同的部分', () => {
    expect(minimalChange('前面 舊 後面', '前面 新的 後面')).toEqual({ from: 3, to: 4, insert: '新的' });
  });

  it('內容相同時回傳 null', () => {
    expect(minimalChange('abc', 'abc')).toBeNull();
  });

  it('套用後一定等於新內容', () => {
    for (const [before, after] of [
      ['', 'abc'],
      ['abc', ''],
      ['aaa', 'aa'],
      ['abcabc', 'abc'],
      ['😀😀', '😀😁'],
      ['x😀y', 'x😁y'],
    ]) {
      expect(apply(before ?? '', after ?? '')).toBe(after);
    }
  });

  it('不會切在 emoji（surrogate pair）的中間', () => {
    const change = minimalChange('😀', '😁');
    expect(change).toEqual({ from: 0, to: 2, insert: '😁' });
  });
});

describe('mergeWithOrigins（合併結果的每一行來自哪裡）', () => {
  const hunks = diffLines('a\n我的1\nc\n我的2', 'a\n遠端1\nc\n遠端2');

  it('標出每一行的來源，和文字一一對應', () => {
    const result = mergeWithOrigins(hunks, ['both', 'theirs']);
    expect(result.text).toBe('a\n我的1\n遠端1\nc\n遠端2');
    expect(result.origins).toEqual(['same', 'mine', 'theirs', 'same', 'theirs']);
    expect(result.origins.length).toBe(result.text.split('\n').length);
  });

  it('兩者都要（我的在後）：Drive 上的在上面', () => {
    expect(mergeWithOrigins(hunks, ['bothTheirsFirst', 'mine']).origins).toEqual(['same', 'theirs', 'mine', 'same', 'mine']);
  });

  it('記下每一處不同在結果裡從第幾行開始（點「在合併結果中顯示」捲過去用）', () => {
    expect(mergeWithOrigins(hunks, ['both', 'mine']).starts).toEqual([1, 4]);
    // 某一處選到沒有內容的那一邊：那一處是 0 行，起點仍指向它原本的位置
    const added = diffLines('a\nb', 'a\n新的\nb');
    expect(mergeWithOrigins(added, ['mine'])).toEqual({ text: 'a\nb', origins: ['same', 'same'], starts: [1] });
  });
});
