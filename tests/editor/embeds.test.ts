import { describe, expect, it } from 'vitest';
import { embedKindOf, imageMimeType, parseSize, sectionOf } from '../../src/editor/embeds';

describe('嵌入（F-ATT-1、F-ATT-4）', () => {
  it('圖片的類型只看副檔名（不採用 Drive 上記錄的類型；2026-11-02 安全性審查）', () => {
    expect(imageMimeType('圖.PNG')).toBe('image/png');
    expect(imageMimeType('照片.jpeg')).toBe('image/jpeg');
    expect(imageMimeType('圖示.svg')).toBe('image/svg+xml');
    // 不是圖片副檔名：只能下載，不會被瀏覽器當成網頁顯示
    expect(imageMimeType('偽裝.html')).toBe('application/octet-stream');
    expect(imageMimeType('沒有副檔名')).toBe('application/octet-stream');
  });

  it('依副檔名判斷：圖片、筆記（沒有副檔名也是筆記）、其他附件', () => {
    expect(embedKindOf('圖.PNG')).toBe('image');
    expect(embedKindOf('a.svg')).toBe('image');
    expect(embedKindOf('筆記.md')).toBe('note');
    expect(embedKindOf('筆記')).toBe('note');
    expect(embedKindOf('文件.pdf')).toBe('pdf');
    expect(embedKindOf('錄音.m4a')).toBe('audio');
    expect(embedKindOf('影片.MP4')).toBe('video');
    expect(embedKindOf('影片.webm')).toBe('video');
    expect(embedKindOf('白板.canvas')).toBe('other');
  });

  it('圖片大小：|300、|300x200；一般的文字不是大小', () => {
    expect(parseSize('300')).toEqual({ width: 300, height: null });
    expect(parseSize('300x200')).toEqual({ width: 300, height: 200 });
    expect(parseSize('別名')).toBeNull();
    expect(parseSize(null)).toBeNull();
  });

  it('嵌入筆記的一部分：標題到下一個同層標題之前；區塊是有 ^id 的那一段', () => {
    const text = '# 一\n甲\n## 一之一\n乙\n# 二\n丙\n\n第一行\n第二行 ^blk\n\n後面';
    expect(sectionOf(text, { heading: '一', block: null })).toBe('# 一\n甲\n## 一之一\n乙');
    expect(sectionOf(text, { heading: '一之一', block: null })).toBe('## 一之一\n乙');
    expect(sectionOf(text, { heading: null, block: 'blk' })).toBe('第一行\n第二行');
    expect(sectionOf(text, { heading: '不存在', block: null })).toBeNull();
    expect(sectionOf(text, { heading: null, block: null })).toBe(text);
  });
});
