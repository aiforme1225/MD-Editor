import { describe, expect, it } from 'vitest';
import { findAnchor } from '../../src/editor/anchors';

const doc = '# 標題\n\n## 第二章 ##\n內容 ^abc123\n### Setup';

describe('findAnchor（F-LINK-2）', () => {
  it('標題（不分大小寫、忽略結尾的 #）', () => {
    expect(findAnchor(doc, { heading: '第二章', block: null })).toBe(doc.indexOf('## 第二章'));
    expect(findAnchor(doc, { heading: 'setup', block: null })).toBe(doc.indexOf('### Setup'));
  });

  it('區塊 ID', () => {
    expect(findAnchor(doc, { heading: null, block: 'abc123' })).toBe(doc.indexOf('內容'));
  });

  it('找不到', () => {
    expect(findAnchor(doc, { heading: '不存在', block: null })).toBeNull();
    expect(findAnchor(doc, { heading: null, block: 'abc' })).toBeNull();
  });
});
