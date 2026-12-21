import { describe, expect, it } from 'vitest';
import type { VaultFile } from '../../src/vault/resolve';
import { pushRecent, rankSwitcher, switcherKey } from '../../src/ui/switcher';
import { ancestorsOf, buildTree, displayName, fileTooltip, type FolderNode, isShownByDefault } from '../../src/ui/tree';

const file = (path: string, id = path): VaultFile => ({
  id,
  path,
  name: path.slice(path.lastIndexOf('/') + 1),
  parentId: 'p',
  mimeType: path.endsWith('.md') ? 'text/markdown' : 'image/png',
});

/** 樹的文字表示，方便比對：資料夾加 /，縮排表示層級 */
function outline(folder: FolderNode, depth = 0): string[] {
  return folder.children.flatMap((child) =>
    child.kind === 'folder'
      ? [`${'  '.repeat(depth)}${child.name}/`, ...outline(child, depth + 1)]
      : [`${'  '.repeat(depth)}${child.file.name}`],
  );
}

describe('檔案樹（F-UI-1）', () => {
  it('資料夾在前、檔案在後；名稱依自然順序（筆記2 在 筆記10 前面）', () => {
    const folders = new Map([
      ['', 'root'],
      ['專案', 'f1'],
      ['專案/子', 'f2'],
      ['日記', 'f3'],
    ]);
    const files = [file('筆記10.md'), file('筆記2.md'), file('專案/會議.md'), file('專案/子/深.md'), file('專案/圖.png')];
    const lines = outline(buildTree(files, folders));
    // 資料夾在前（中文資料夾彼此的先後依執行環境的排序規則，這裡不比）
    expect(lines.indexOf('日記/')).toBeLessThan(lines.indexOf('筆記2.md'));
    expect(lines.indexOf('專案/')).toBeLessThan(lines.indexOf('筆記2.md'));
    expect(lines.indexOf('  子/')).toBeLessThan(lines.indexOf('  會議.md'));
    expect(lines).toContain('    深.md');
    // 數字依大小排序
    expect(lines.indexOf('筆記2.md')).toBeLessThan(lines.indexOf('筆記10.md'));
  });

  it('空資料夾也顯示；上層資料夾不在清單裡的項目不顯示', () => {
    const tree = buildTree([file('不見/孤兒.md')], new Map([['', 'root'], ['空的', 'e']]));
    expect(outline(tree)).toEqual(['空的/']);
  });

  it('所在的每一層資料夾（開啟筆記時自動展開，F-UI-4）', () => {
    expect(ancestorsOf('a/b/c.md')).toEqual(['a', 'a/b']);
    expect(ancestorsOf('c.md')).toEqual([]);
  });

  it('顯示名稱：筆記省略 .md，附件分開顯示副檔名', () => {
    expect(displayName(file('a/會議.md'))).toEqual({ name: '會議', ext: null });
    expect(displayName(file('圖片.PNG'))).toEqual({ name: '圖片', ext: 'png' });
  });
});

describe('快速切換（F-UI-5）', () => {
  const files = [file('會議.md', 'm'), file('專案/會議紀錄.md', 'r'), file('讀書筆記.md', 'b'), file('圖.png', 'img')];
  const aliases = [{ file: files[2] as VaultFile, alias: '原子習慣' }];

  it('沒有輸入：最近開過的在前面，只列筆記（不列附件）', () => {
    expect(rankSwitcher(files, aliases, ['b', 'r'], '').map((item) => item.file.id)).toEqual(['b', 'r', 'm']);
  });

  it('依檔名、路徑模糊搜尋（含中文）；最近開過的加分', () => {
    expect(rankSwitcher(files, [], [], '會議').map((item) => item.file.id)).toEqual(['m', 'r']);
    expect(rankSwitcher(files, [], ['r'], '會議')[0]?.file.id).toBe('r');
    expect(rankSwitcher(files, [], [], '專案').map((item) => item.file.id)).toEqual(['r']);
  });

  it('用別名找得到，並標出是哪個別名', () => {
    expect(rankSwitcher(files, aliases, [], '原子')).toEqual([{ file: files[2], alias: '原子習慣' }]);
  });

  it('同一篇重複的別名只列一次；清單的識別不會重複（第 5 批審查）', () => {
    const doubled = [...aliases, ...aliases];
    const items = rankSwitcher(files, doubled, [], '原子');
    expect(items).toEqual([{ file: files[2], alias: '原子習慣' }]);
    // 用檔名找到的和用空字串別名找到的，識別也不同
    const keys = [switcherKey({ file: files[0] as VaultFile, alias: null }), switcherKey({ file: files[0] as VaultFile, alias: '' })];
    expect(new Set(keys).size).toBe(2);
  });

  it('找不到時是空的（畫面上改顯示「建立新筆記」）', () => {
    expect(rankSwitcher(files, aliases, [], '完全不存在的名字')).toEqual([]);
  });

  it('最近開過：新的放最前面、不重複、最多 30 篇', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent(Array.from({ length: 30 }, (_, i) => String(i)), 'x')).toHaveLength(30);
  });
});

describe('預設顯示的檔案（F-UI-1）', () => {
  it('筆記與常見附件預設顯示；.canvas、.json 等切換「顯示所有檔案」才出現', () => {
    expect(['a.md', '圖.PNG', '文件.pdf', '錄音.m4a', '影片.mp4'].every((name) => isShownByDefault(file(name)))).toBe(true);
    expect(['白板.canvas', '設定.json', '資料.base'].some((name) => isShownByDefault(file(name)))).toBe(false);
  });
});

describe('檔案樹的滑鼠提示（F-UI-1）', () => {
  it('完整路徑＋修改時間；沒有修改時間或時間格式不對時只有路徑', () => {
    const text = fileTooltip({ path: '專案/會議.md', modifiedTime: '2026-11-02T03:04:00Z' });
    expect(text.startsWith('專案/會議.md\n修改時間：')).toBe(true);
    expect(text).toContain('2026');
    expect(fileTooltip({ path: '專案/會議.md' })).toBe('專案/會議.md');
    expect(fileTooltip({ path: 'a.md', modifiedTime: 'not a date' })).toBe('a.md');
  });
});
