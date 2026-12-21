import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { frontmatterOf, parseProperties, propertiesPreview } from '../../src/editor/properties';

describe('屬性面板：解析（F-SYN-4，不使用 YAML 函式庫）', () => {
  it('單一值、行內清單、縮排清單、空白值、引號、行內註解', () => {
    expect(parseProperties('title: 讀書筆記\ntags: [讀書, "專案"]\naliases:\n  - 甲  # 註解\n  - 乙\nempty:\nrating: 4  # 行內註解')).toEqual({
      kind: 'parsed',
      items: [
        { key: 'title', values: ['讀書筆記'], list: false },
        { key: 'tags', values: ['讀書', '專案'], list: true },
        { key: 'aliases', values: ['甲', '乙'], list: true },
        { key: 'empty', values: [], list: false },
        { key: 'rating', values: ['4'], list: false },
      ],
    });
  });

  it('看不懂的寫法（巢狀、多行字串、沒有冒號）只顯示原文', () => {
    expect(parseProperties('a:\n  b: 1').kind).toBe('raw');
    expect(parseProperties('a: |\n  多行').kind).toBe('raw');
    expect(parseProperties('只有文字').kind).toBe('raw');
  });

  it('frontmatter 的範圍到結尾的 --- 那一行為止', () => {
    const text = '---\ntitle: x\n---\n# 內文';
    expect(frontmatterOf(text)?.to).toBe(text.indexOf('\n# 內文'));
    expect(frontmatterOf('# 沒有 frontmatter')).toBeNull();
  });
});

describe('即時預覽時保護 frontmatter（鐵則 S-7）', () => {
  const text = '---\ntitle: x\n---\n內文';
  const to = text.indexOf('\n內文');
  const state = EditorState.create({ doc: text, extensions: [propertiesPreview] });

  it('打字、刪除改到 frontmatter 的不套用', () => {
    expect(state.update({ changes: { from: 0, insert: '字' }, userEvent: 'input.type' }).state.doc.toString()).toBe(text);
    expect(state.update({ changes: { from: 5, to: 6 }, userEvent: 'delete.backward' }).state.doc.toString()).toBe(text);
    // 刪掉 --- 後面的換行（會把內文接到 --- 上）也不行
    expect(state.update({ changes: { from: to, to: to + 1 }, userEvent: 'delete.backward' }).state.doc.toString()).toBe(text);
    // 在 --- 後面直接打字（會變成 ---字）也不行
    expect(state.update({ changes: { from: to, insert: '字' }, userEvent: 'input.type' }).state.doc.toString()).toBe(text);
  });

  it('在結尾換行、改內文都可以；不是使用者輸入的變更（載入新版本）不攔', () => {
    expect(state.update({ changes: { from: to, insert: '\n新的一行' }, userEvent: 'input.type' }).state.doc.toString()).toBe(
      '---\ntitle: x\n---\n新的一行\n內文',
    );
    expect(state.update({ changes: { from: text.length, insert: '！' }, userEvent: 'input.type' }).state.doc.toString()).toBe(`${text}！`);
    expect(state.update({ changes: { from: 4, to: 9, insert: 'name' } }).state.doc.toString()).toBe('---\nname: x\n---\n內文');
  });
});
