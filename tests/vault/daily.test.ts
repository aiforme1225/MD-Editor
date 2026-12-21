import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  adjacentDailyNote,
  dailyNotePath,
  dateOfDailyNote,
  fillTemplate,
  findDailyNote,
  formatDate,
  parseDailySettings,
  parseTemplateSettings,
  templateFiles,
} from '../../src/vault/daily';
import type { VaultFile } from '../../src/vault/resolve';

const OBSIDIAN = join(import.meta.dirname, '../fixtures/vault/.obsidian');
const file = (path: string): VaultFile => ({ id: path, path, name: path.slice(path.lastIndexOf('/') + 1), parentId: 'p', mimeType: 'text/markdown' });
const date = new Date(2026, 9, 22, 9, 5, 7); // 2026-10-22（四）09:05:07

describe('日期格式（相容 moment.js 的常用寫法）', () => {
  it('年月日、星期、時間、文字', () => {
    expect(formatDate(date, 'YYYY-MM-DD')).toBe('2026-10-22');
    expect(formatDate(date, 'YYYY/MM/YYYY-MM-DD dddd')).toBe('2026/10/2026-10-22 Thursday');
    expect(formatDate(date, 'MMM Do, YY ddd')).toBe('Oct 22nd, 26 Thu');
    expect(formatDate(date, 'HH:mm:ss A h a')).toBe('09:05:07 AM 9 am');
    expect(formatDate(date, '[第]Q[季] [W]WW')).toBe('第4季 W43');
    expect(formatDate(new Date(2026, 0, 1), 'D Do M DDD')).toBe('1 1st 1 1');
  });
});

describe('日記（F-PLUG-1、F-PLUG-2，只開啟已存在的）', () => {
  const settings = parseDailySettings(readFileSync(join(OBSIDIAN, 'daily-notes.json'), 'utf8'));
  const files = [file('日記/2026-10-20.md'), file('日記/2026-10-22.md'), file('日記/2026-09-01.md'), file('首頁.md')];

  it('讀取測試用 vault 的日記設定；沒有設定時是根目錄、YYYY-MM-DD', () => {
    expect(settings).toEqual({ folder: '日記', format: 'YYYY-MM-DD' });
    expect(parseDailySettings(null)).toEqual({ folder: '', format: 'YYYY-MM-DD' });
    expect(parseDailySettings('壞掉的 JSON')).toEqual({ folder: '', format: 'YYYY-MM-DD' });
  });

  it('今天的日記：存在就找得到，不存在是 null（不建立）', () => {
    expect(dailyNotePath(settings, date)).toBe('日記/2026-10-22.md');
    expect(findDailyNote(files, settings, date)?.path).toBe('日記/2026-10-22.md');
    expect(findDailyNote(files, settings, new Date(2026, 9, 23))).toBeNull();
  });

  it('前一篇／後一篇已經存在的日記（跳過中間沒有的日子）', () => {
    expect(adjacentDailyNote(files, settings, date, -1)?.path).toBe('日記/2026-10-20.md');
    expect(adjacentDailyNote(files, settings, new Date(2026, 9, 20), -1)?.path).toBe('日記/2026-09-01.md');
    expect(adjacentDailyNote(files, settings, date, 1)).toBeNull();
  });

  it('判斷某篇是哪一天的日記', () => {
    expect(dateOfDailyNote(file('日記/2026-09-01.md'), settings, date)?.getDate()).toBe(1);
    expect(dateOfDailyNote(file('首頁.md'), settings, date)).toBeNull();
  });

  it('一定不是日記的檔案（不在日記資料夾、長度不對、不是 .md）直接排除，不逐日試算', () => {
    expect(dateOfDailyNote(file('日記/很長很長的一般筆記標題.md'), settings, date)).toBeNull();
    expect(dateOfDailyNote(file('日記/2026-09-01.png'), settings, date)).toBeNull();
    const started = performance.now();
    for (let i = 0; i < 50; i++) dateOfDailyNote(file('專案/會議.md'), settings, date);
    expect(performance.now() - started).toBeLessThan(200);
    // 月份名稱長短不一的格式也照樣找得到
    const named = { folder: '', format: 'MMMM D, YYYY' };
    expect(dateOfDailyNote(file('September 1, 2026.md'), named, date)?.getMonth()).toBe(8);
    expect(dateOfDailyNote(file('May 10, 2026.md'), named, date)?.getMonth()).toBe(4);
  });
});

describe('範本（F-PLUG-3）', () => {
  const settings = parseTemplateSettings(readFileSync(join(OBSIDIAN, 'templates.json'), 'utf8'));

  it('讀取範本設定；沒有資料夾時範本功能是關的', () => {
    expect(settings).toEqual({ folder: '範本', dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' });
    expect(parseTemplateSettings('{}').folder).toBeNull();
    expect(templateFiles([file('範本/會議範本.md'), file('範本/圖.png'), file('其他.md')], settings).map((item) => item.path)).toEqual([
      '範本/會議範本.md',
    ]);
  });

  it('替換 {{title}}、{{date}}、{{time}}、{{date:格式}}、{{time:格式}}；其他大括號照原文', () => {
    const text = '# {{title}}\n日期 {{date}} {{time}}\n{{date:YYYY年M月D日}} {{ time:HH點 }}\n{{其他}}';
    expect(fillTemplate(text, { title: '會議', now: date, settings })).toBe('# 會議\n日期 2026-10-22 09:05\n2026年10月22日 09點\n{{其他}}');
  });
});
