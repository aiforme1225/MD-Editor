import { describe, expect, it } from 'vitest';
import { closeOtherTabs, closeTab, closeTabsToRight, moveTab, neighborTab, type NoteTab, openInTabs } from '../../src/ui/tabs';

const tab = (id: string): NoteTab => ({ id, title: id, path: `${id}.md` });
const ids = (tabs: readonly NoteTab[]) => tabs.map((item) => item.id);

describe('多分頁（F-UI-7）', () => {
  const tabs = [tab('a'), tab('b'), tab('c')];

  it('開啟：已經有分頁就不動；新分頁插在目前的右邊；否則取代目前的分頁', () => {
    expect(ids(openInTabs(tabs, 'b', tab('c'), false))).toEqual(['a', 'b', 'c']);
    expect(ids(openInTabs(tabs, 'b', tab('x'), true))).toEqual(['a', 'b', 'x', 'c']);
    expect(ids(openInTabs(tabs, 'b', tab('x'), false))).toEqual(['a', 'x', 'c']);
    expect(ids(openInTabs([], null, tab('x'), false))).toEqual(['x']);
  });

  it('已經開著的分頁：更新名稱與路徑（例如在 Obsidian 改名後）', () => {
    expect(openInTabs(tabs, 'a', { id: 'b', title: '新名字', path: '新/路徑.md' }, false)[1]).toEqual({ id: 'b', title: '新名字', path: '新/路徑.md' });
  });

  it('關閉：關的是目前的分頁時換到右邊的，沒有就左邊的', () => {
    expect(closeTab(tabs, 'b', 'b')).toEqual({ tabs: [tab('a'), tab('c')], next: tab('c') });
    expect(closeTab(tabs, 'c', 'c').next).toEqual(tab('b'));
    expect(closeTab(tabs, 'a', 'c')).toEqual({ tabs: [tab('b'), tab('c')], next: null });
  });

  it('拖曳排序與相鄰分頁（頭尾相接）', () => {
    expect(ids(moveTab(tabs, 0, 2))).toEqual(['b', 'c', 'a']);
    expect(ids(moveTab(tabs, 2, 0))).toEqual(['c', 'a', 'b']);
    expect(neighborTab(tabs, 'c', 1)?.id).toBe('a');
    expect(neighborTab(tabs, 'a', -1)?.id).toBe('c');
    expect(neighborTab([tab('a')], 'a', 1)).toBeNull();
  });
});

describe('分頁右鍵選單：關閉其他、關閉右側（F-UI-7）', () => {
  const tabs = [tab('a'), tab('b'), tab('c'), tab('d')];

  it('關閉其他：只留按右鍵的那個；目前的分頁被關掉時換過去', () => {
    expect(closeOtherTabs(tabs, 'b', 'b')).toEqual({ tabs: [tab('b')], next: null });
    expect(closeOtherTabs(tabs, 'b', 'd')).toEqual({ tabs: [tab('b')], next: tab('b') });
    expect(ids(closeOtherTabs(tabs, 'x', 'a').tabs)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('關閉右側：留下它和左邊的；目前的分頁在右邊被關掉時換到它', () => {
    expect(closeTabsToRight(tabs, 'b', 'a')).toEqual({ tabs: [tab('a'), tab('b')], next: null });
    expect(closeTabsToRight(tabs, 'b', 'd')).toEqual({ tabs: [tab('a'), tab('b')], next: tab('b') });
    // 目前是還沒建立的新筆記（不在清單裡）：一樣換到按右鍵的分頁
    expect(closeTabsToRight(tabs, 'c', null).next).toEqual(tab('c'));
  });
});
