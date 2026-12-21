import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefs } from '../../src/ui/prefs';
import {
  addToolbarDivider,
  defaultToolbarLayout,
  DIVIDER,
  moveToolbarItem,
  normalizeToolbarLayout,
  removeToolbarDivider,
  sameToolbarLayout,
  setToolHidden,
  TOOL_IDS,
  toolbarGroups,
} from '../../src/ui/toolbar-layout';
import { TOOLS } from '../../src/ui/toolbar-tools';

describe('格式工具列的自訂版面（F-ED-11）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('按鈕清單和版面的代號一致', () => {
    expect(Object.keys(TOOLS).sort()).toEqual([...TOOL_IDS].sort());
  });

  it('預設版面：兩邊都包含所有按鈕；電腦版預設隱藏縮排與內部連結，手機全部顯示', () => {
    for (const device of ['desktop', 'mobile'] as const) {
      const ids = defaultToolbarLayout(device).order.filter((id) => id !== DIVIDER);
      expect([...ids].sort()).toEqual([...TOOL_IDS].sort());
    }
    expect(defaultToolbarLayout('desktop').hidden.sort()).toEqual(['indent', 'outdent', 'wikilink']);
    expect(defaultToolbarLayout('mobile').hidden).toEqual([]);
    expect(toolbarGroups(defaultToolbarLayout('desktop'))[0]).toEqual(['undo', 'redo']);
    expect(toolbarGroups(defaultToolbarLayout('desktop'))).toHaveLength(5);
    expect(toolbarGroups(defaultToolbarLayout('mobile'))).toHaveLength(6);
  });

  it('預設值每次都是新的陣列，改了不影響預設', () => {
    defaultToolbarLayout('desktop').order.pop();
    expect(defaultToolbarLayout('desktop').order).toContain('wikilink');
  });

  it('整理讀到的資料：不認得的丟掉、重複的只留一個，新按鈕排最後並隱藏', () => {
    const layout = normalizeToolbarLayout({ order: ['bold', 'bold', 'nope', 7, DIVIDER, 'italic'], hidden: ['italic', 'nope'] }, 'desktop');
    expect(layout.order.slice(0, 3)).toEqual(['bold', DIVIDER, 'italic']);
    expect([...layout.order.filter((id) => id !== DIVIDER)].sort()).toEqual([...TOOL_IDS].sort());
    expect(layout.hidden).toContain('italic');
    expect(layout.hidden).toContain('undo');
    expect(layout.hidden).not.toContain('bold');
    expect(layout.hidden).not.toContain('nope');
  });

  it('自訂之後才新增的 Hn：排在 H3 後面，跟著 H3 顯示或隱藏；沒有 H3 就排最後並隱藏', () => {
    const stored = { order: ['bold', 'heading-3', DIVIDER, 'italic'], hidden: [] };
    const shown = normalizeToolbarLayout(stored, 'desktop');
    expect(shown.order.slice(0, 3)).toEqual(['bold', 'heading-3', 'heading-more']);
    expect(shown.hidden).not.toContain('heading-more');
    expect(normalizeToolbarLayout({ ...stored, hidden: ['heading-3'] }, 'desktop').hidden).toContain('heading-more');
    expect(normalizeToolbarLayout({ order: ['bold'], hidden: [] }, 'desktop').hidden).toContain('heading-more');
  });

  it('H4～H6 收在 Hn 的選單裡，工具列上只顯示 H1～H3 和 Hn', () => {
    expect(TOOLS['heading-more']?.menu?.map((tool) => tool.label)).toEqual(['標題 4', '標題 5', '標題 6']);
    for (const device of ['desktop', 'mobile'] as const) {
      expect(toolbarGroups(defaultToolbarLayout(device)).find((group) => group.includes('heading-1'))).toEqual([
        'heading-1',
        'heading-2',
        'heading-3',
        'heading-more',
      ]);
    }
  });

  it('格式不對時用預設值', () => {
    for (const bad of [null, 'x', 3, {}, { order: 'bold' }]) {
      expect(normalizeToolbarLayout(bad, 'mobile')).toEqual(defaultToolbarLayout('mobile'));
    }
  });

  it('移動：移到指定位置；超出範圍不動', () => {
    const layout = { order: ['bold', 'italic', 'link'], hidden: [] };
    expect(moveToolbarItem(layout, 0, 2).order).toEqual(['italic', 'link', 'bold']);
    expect(moveToolbarItem(layout, 2, 0).order).toEqual(['link', 'bold', 'italic']);
    expect(moveToolbarItem(layout, 0, 3)).toBe(layout);
    expect(moveToolbarItem(layout, -1, 1)).toBe(layout);
  });

  it('隱藏與顯示：順序不變', () => {
    const layout = { order: ['bold', 'italic'], hidden: [] };
    const off = setToolHidden(layout, 'bold', true);
    expect(off.hidden).toEqual(['bold']);
    expect(off.order).toEqual(layout.order);
    expect(setToolHidden(off, 'bold', true).hidden).toEqual(['bold']);
    expect(setToolHidden(off, 'bold', false).hidden).toEqual([]);
  });

  it('分組線：可以新增、刪除；不能拿來刪按鈕', () => {
    const layout = { order: ['bold', DIVIDER, 'italic'], hidden: [] };
    expect(addToolbarDivider(layout).order).toEqual([DIVIDER, 'bold', DIVIDER, 'italic']);
    expect(removeToolbarDivider(layout, 1).order).toEqual(['bold', 'italic']);
    expect(removeToolbarDivider(layout, 0)).toBe(layout);
  });

  it('畫工具列：去掉隱藏的按鈕，空的組不留（不會有連續或多餘的分組線）', () => {
    const layout = { order: [DIVIDER, 'bold', DIVIDER, DIVIDER, 'italic', DIVIDER, 'link', DIVIDER], hidden: ['link'] };
    expect(toolbarGroups(layout)).toEqual([['bold'], ['italic']]);
    expect(toolbarGroups({ order: ['bold'], hidden: ['bold'] })).toEqual([]);
  });

  it('比較版面：隱藏的順序不算差別，排列順序算', () => {
    const a = { order: ['bold', 'italic'], hidden: ['bold', 'italic'] };
    expect(sameToolbarLayout(a, { order: ['bold', 'italic'], hidden: ['italic', 'bold'] })).toBe(true);
    expect(sameToolbarLayout(a, { order: ['italic', 'bold'], hidden: ['bold', 'italic'] })).toBe(false);
  });

  it('電腦版與手機版各記一份；被改壞時用預設值', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(prefs.toolbarLayout('desktop')).toEqual(defaultToolbarLayout('desktop'));
    const custom = setToolHidden(defaultToolbarLayout('desktop'), 'bold', true);
    prefs.setToolbarLayout('desktop', custom);
    expect(prefs.toolbarLayout('desktop')).toEqual(custom);
    expect(prefs.toolbarLayout('mobile')).toEqual(defaultToolbarLayout('mobile'));
    store.set('md-editor:toolbarLayout:desktop', '{壞掉');
    expect(prefs.toolbarLayout('desktop')).toEqual(defaultToolbarLayout('desktop'));
  });
});
