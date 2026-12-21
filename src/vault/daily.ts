/**
 * 日記與範本（規格書 F-PLUG-1～F-PLUG-3，Obsidian 核心外掛「日記」「範本」）：
 * - 讀取 `.obsidian/daily-notes.json`、`.obsidian/templates.json`（只讀，鐵則 S-1）
 * - 日期格式相容 moment.js 的常用寫法（Obsidian 用 moment.js）
 * - 日記只開啟已經存在的，不自動建立（第 10 章、風險 R12：避免和手機 Obsidian 同時建立同名檔案）
 * - 範本插入時替換 {{title}}、{{date}}、{{time}}、{{date:格式}}、{{time:格式}}
 * 這個模組只整理資料；讀取 Drive 的部分（loadPluginSettings）也只有列出與下載。
 */
import type { DriveClient } from '../drive/client';
import { isMarkdownName, nameKey } from './filename';
import { stripMd, type VaultFile } from './resolve';
import { findConfigFolder } from './vault';

export interface DailySettings {
  /** 日記資料夾（從根目錄起算，根目錄是空字串） */
  folder: string;
  /** 檔名的日期格式（moment.js），可以含 `/` 分出子資料夾 */
  format: string;
}

export interface TemplateSettings {
  /** 範本資料夾；沒有設定時是 null（範本功能沒開） */
  folder: string | null;
  dateFormat: string;
  timeFormat: string;
}

export const DEFAULT_DAILY: DailySettings = { folder: '', format: 'YYYY-MM-DD' };
export const DEFAULT_TEMPLATES: TemplateSettings = { folder: null, dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' };

const cleanFolder = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/^\/+|\/+$/g, '') : '');
const cleanFormat = (value: unknown, fallback: string) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback);

function parseJson(text: string | null): Record<string, unknown> {
  try {
    const value: unknown = text ? JSON.parse(text) : {};
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function parseDailySettings(text: string | null): DailySettings {
  const data = parseJson(text);
  return { folder: cleanFolder(data.folder), format: cleanFormat(data.format, DEFAULT_DAILY.format) };
}

export function parseTemplateSettings(text: string | null): TemplateSettings {
  const data = parseJson(text);
  const folder = cleanFolder(data.folder);
  return {
    folder: folder === '' ? null : folder,
    dateFormat: cleanFormat(data.dateFormat, DEFAULT_TEMPLATES.dateFormat),
    timeFormat: cleanFormat(data.timeFormat, DEFAULT_TEMPLATES.timeFormat),
  };
}

/** 讀取日記與範本的設定（只讀 `.obsidian/` 裡的兩個檔案，鐵則 S-1）；讀不到時用預設值 */
export async function loadPluginSettings(
  drive: Pick<DriveClient, 'listChildren' | 'download'>,
  vaultId: string,
): Promise<{ daily: DailySettings; templates: TemplateSettings }> {
  try {
    const configId = await findConfigFolder(drive, vaultId);
    if (!configId) return { daily: DEFAULT_DAILY, templates: DEFAULT_TEMPLATES };
    const files = await drive.listChildren(configId);
    const read = async (name: string) => {
      const file = files.find((item) => item.name === name);
      return file ? new TextDecoder().decode(await drive.download(file.id)) : null;
    };
    const [daily, templates] = await Promise.all([read('daily-notes.json'), read('templates.json')]);
    return { daily: parseDailySettings(daily), templates: parseTemplateSettings(templates) };
  } catch {
    return { daily: DEFAULT_DAILY, templates: DEFAULT_TEMPLATES };
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** ISO 週數（moment 的 W／WW）與當週的年份 */
function isoWeek(date: Date): { week: number; year: number } {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return { week: Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7), year: target.getUTCFullYear() };
}

/**
 * moment.js 格式的常用寫法（英文名稱，和 Obsidian 預設語系相同）：
 * YYYY YY Q MMMM MMM MM M DDDD DDD DD D Do dddd ddd dd d E e WW W GGGG HH H hh h mm m ss s A a X x，
 * `[文字]` 原樣輸出。
 */
export function formatDate(date: Date, format: string): string {
  const hours = date.getHours();
  const start = new Date(date.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - start.getTime()) / 86400000) + 1;
  const ordinal = (n: number) => {
    const rest = n % 100;
    return `${n}${rest >= 11 && rest <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
  };
  const week = isoWeek(date);
  const tokens: Record<string, () => string> = {
    YYYY: () => String(date.getFullYear()),
    YY: () => pad(date.getFullYear() % 100),
    Q: () => String(Math.floor(date.getMonth() / 3) + 1),
    MMMM: () => MONTHS[date.getMonth()] ?? '',
    MMM: () => (MONTHS[date.getMonth()] ?? '').slice(0, 3),
    MM: () => pad(date.getMonth() + 1),
    M: () => String(date.getMonth() + 1),
    DDDD: () => pad(dayOfYear, 3),
    DDD: () => String(dayOfYear),
    Do: () => ordinal(date.getDate()),
    DD: () => pad(date.getDate()),
    D: () => String(date.getDate()),
    dddd: () => WEEKDAYS[date.getDay()] ?? '',
    ddd: () => (WEEKDAYS[date.getDay()] ?? '').slice(0, 3),
    dd: () => (WEEKDAYS[date.getDay()] ?? '').slice(0, 2),
    d: () => String(date.getDay()),
    E: () => String(date.getDay() || 7),
    e: () => String(date.getDay()),
    GGGG: () => String(week.year),
    WW: () => pad(week.week),
    W: () => String(week.week),
    HH: () => pad(hours),
    H: () => String(hours),
    hh: () => pad(hours % 12 || 12),
    h: () => String(hours % 12 || 12),
    mm: () => pad(date.getMinutes()),
    m: () => String(date.getMinutes()),
    ss: () => pad(date.getSeconds()),
    s: () => String(date.getSeconds()),
    A: () => (hours < 12 ? 'AM' : 'PM'),
    a: () => (hours < 12 ? 'am' : 'pm'),
    X: () => String(Math.floor(date.getTime() / 1000)),
    x: () => String(date.getTime()),
  };
  const pattern = /\[([^\]]*)\]|YYYY|YY|Q|MMMM|MMM|MM|M|DDDD|DDD|Do|DD|D|dddd|ddd|dd|d|E|e|GGGG|WW|W|HH|H|hh|h|mm|m|ss|s|A|a|X|x/g;
  return format.replace(pattern, (match, literal: string | undefined) => (literal !== undefined ? literal : (tokens[match]?.() ?? match)));
}

/** 某一天的日記在 vault 中的路徑 */
export function dailyNotePath(settings: DailySettings, date: Date): string {
  const name = `${formatDate(date, settings.format)}.md`;
  return settings.folder ? `${settings.folder}/${name}` : name;
}

/** 找出已經存在的日記檔案；不存在時回傳 null（不建立） */
export function findDailyNote(files: readonly VaultFile[], settings: DailySettings, date: Date): VaultFile | null {
  const key = nameKey(dailyNotePath(settings, date));
  return files.find((file) => nameKey(file.path) === key) ?? null;
}

const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);

/**
 * 日記路徑可能的長度範圍：用一年中各月份、幾個不同位數的日子格式化，月份與星期的英文名稱、序數（1st、11th）長度都不同。
 * 只用來快速排除「一定不是日記」的檔案，不用逐日試算。
 */
function dailyPathLengths(settings: DailySettings): { min: number; max: number } {
  let min = Infinity;
  let max = 0;
  for (let month = 0; month < 12; month++) {
    for (const day of [1, 2, 3, 9, 10, 11, 21, 22, 28]) {
      const length = dailyNotePath(settings, new Date(2024, month, day, 12)).length;
      min = Math.min(min, length);
      max = Math.max(max, length);
    }
  }
  return { min, max };
}

/** 某個檔案是哪一天的日記（往前後找最多 10 年）；不是日記時回傳 null */
export function dateOfDailyNote(file: VaultFile, settings: DailySettings, around = new Date()): Date | null {
  const key = nameKey(file.path);
  // 先排除一定不是日記的：不是 .md、不在日記資料夾、路徑長度不可能（不然要試算 7 千多個日期）
  if (!isMarkdownName(file.name)) return null;
  if (settings.folder && !key.startsWith(`${nameKey(settings.folder)}/`)) return null;
  const lengths = dailyPathLengths(settings);
  if (key.length < lengths.min || key.length > lengths.max) return null;
  for (let offset = 0; offset <= 3660; offset++) {
    for (const date of offset === 0 ? [addDays(around, 0)] : [addDays(around, -offset), addDays(around, offset)]) {
      if (nameKey(dailyNotePath(settings, date)) === key) return date;
    }
  }
  return null;
}

/** 前一篇或後一篇「已經存在」的日記（F-PLUG-2，最多往前後找一年）；沒有時回傳 null */
export function adjacentDailyNote(files: readonly VaultFile[], settings: DailySettings, from: Date, step: 1 | -1): VaultFile | null {
  const byPath = new Map(files.map((file) => [nameKey(file.path), file]));
  for (let offset = 1; offset <= 366; offset++) {
    const found = byPath.get(nameKey(dailyNotePath(settings, addDays(from, step * offset))));
    if (found) return found;
  }
  return null;
}

/** 範本資料夾裡的筆記（F-PLUG-3）；範本功能沒設定資料夾時是空的 */
export function templateFiles(files: readonly VaultFile[], settings: TemplateSettings): VaultFile[] {
  if (!settings.folder) return [];
  const prefix = `${nameKey(settings.folder)}/`;
  return files.filter((file) => isMarkdownName(file.name) && nameKey(file.path).startsWith(prefix));
}

/** 替換範本的變數：{{title}}、{{date}}、{{time}}、{{date:格式}}、{{time:格式}}（比照 Obsidian 核心範本外掛） */
export function fillTemplate(text: string, values: { title: string; now: Date; settings: TemplateSettings }): string {
  return text.replace(/\{\{\s*(title|date|time)(?::([^}]*))?\s*\}\}/gi, (_match, name: string, format: string | undefined) => {
    const key = name.toLowerCase();
    if (key === 'title') return values.title;
    const fallback = key === 'date' ? values.settings.dateFormat : values.settings.timeFormat;
    return formatDate(values.now, format?.trim() ? format.trim() : fallback);
  });
}

export const titleOf = (path: string) => stripMd(path.slice(path.lastIndexOf('/') + 1));
