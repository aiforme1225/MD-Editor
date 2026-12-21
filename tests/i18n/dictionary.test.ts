/**
 * 多語系（src/i18n）：每一句介面文字都有英、日、韓譯文，沒有漏包的中文、沒有多餘的舊譯文，
 * 帶入值（{0}、{1}）和原文一致。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { dateLocale, detectLocale, getLocale, loadLocale, t } from '../../src/i18n';
import en from '../../src/i18n/en';
import ja from '../../src/i18n/ja';
import ko from '../../src/i18n/ko';
import { sponsorUrl } from '../../src/ui/sponsor';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
/** 程式裡的 t('…') 呼叫 */
const CALL = /(?<![\w.$])t\('((?:[^'\\]|\\.)*)'/g;
const blank = (match: string) => match.replace(/[^\n]/g, ' ');

/** src/ 底下的程式（去掉註解，保留行號） */
const sources = readdirSync(SRC, { recursive: true })
  .map((name) => String(name).replaceAll('\\', '/'))
  .filter((name) => /\.(ts|svelte)$/.test(name) && !name.startsWith('i18n/'))
  .map((name) => ({
    name,
    code: readFileSync(SRC + name, 'utf8')
      .replace(/<!--[\s\S]*?-->/g, blank)
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1'),
  }));

/** 字串字面值還原成實際文字（處理 \n、\\、\'） */
const unescape = (raw: string) => raw.replace(/\\(.)/g, (_match, char: string) => (char === 'n' ? '\n' : char));
const used = new Set(sources.flatMap(({ code }) => [...code.matchAll(CALL)].map((match) => unescape(match[1]!))));

const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\d)/g)].map((match) => match[1]))].sort();

/** 不是介面文字，本來就不翻譯的地方（檔名：那一行必須含有的文字） */
const ALLOWED: [file: string, text: string][] = [
  ['main.ts', '找不到 #app 掛載點'],
  ['editor/create-editor.ts', 'FULL_WIDTH_MARKERS'],
  ['ui/help-doc.ts', 'TOC_HEADINGS'],
  ['ui/help-manual.ts', '使用說明書.md?raw'],
  ['vault/vault.ts', "name: '新筆記.md'"],
];

afterEach(() => loadLocale('zh'));

describe('多語系', () => {
  it('程式裡沒有漏包 t() 的中文', () => {
    const left = sources.flatMap(({ name, code }) =>
      code
        .replace(CALL, 't(')
        .split('\n')
        .map((line, index) => ({ line, where: `${name}:${index + 1}` }))
        .filter(({ line }) => /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/.test(line))
        .filter(({ line }) => !ALLOWED.some(([file, text]) => file === name && line.includes(text)))
        .map(({ line, where }) => `${where} ${line.trim()}`),
    );
    expect(left).toEqual([]);
  });

  for (const [name, dictionary] of Object.entries({ en, ja, ko })) {
    it(`${name}：每一句都有翻譯、沒有用不到的舊譯文、帶入值一致`, () => {
      expect(used.size).toBeGreaterThan(600);
      expect([...used].filter((key) => !dictionary[key])).toEqual([]);
      expect(Object.keys(dictionary).filter((key) => !used.has(key))).toEqual([]);
      expect(Object.entries(dictionary).filter(([key, value]) => placeholders(key).join() !== placeholders(value).join())).toEqual([]);
    });
  }

  it('英文、韓文譯文沒有殘留的漢字與全形標點', () => {
    for (const dictionary of [en, ko]) {
      expect(Object.values(dictionary).filter((value) => /[\u3000-\u303f\u3400-\u9fff\uff01-\uff5e]/.test(value))).toEqual([]);
    }
  });

  it('帶入值與英文的單複數；找不到譯文時顯示原文', async () => {
    expect(t('{0} 篇筆記', 3)).toBe('3 篇筆記');
    await loadLocale('en');
    expect(t('{0} 篇筆記', 1)).toBe('1 note');
    expect(t('{0} 篇筆記', 3)).toBe('3 notes');
    expect(t('沒有翻譯的句子 {0}', 'x')).toBe('沒有翻譯的句子 x');
    expect(getLocale()).toBe('en');
    expect(dateLocale()).toBe('en-US');
  });

  it('每一句譯文帶入 1 和 2 之後都沒有殘留的 { }（單複數不能巢狀）', async () => {
    for (const locale of ['en', 'ja', 'ko'] as const) {
      await loadLocale(locale);
      const source = readFileSync(fileURLToPath(new URL(`../../src/i18n/${locale}.ts`, import.meta.url)), 'utf8');
      const keys = [...source.matchAll(/^ {2}'((?:[^'\\]|\\.)*)':/gm)].map((match) => match[1]!.replace(/\\(.)/g, '$1'));
      expect(keys.length).toBeGreaterThan(600);
      for (const key of keys) {
        for (const n of [1, 2]) expect(t(key, n, n, n, n, n), `${locale}：${key}`).not.toMatch(/\{\d|\|[^|]*\}/);
      }
    }
  });

  it('帶入值裡的 $ 與 {1} 照原樣顯示，不會被當成語法', () => {
    expect(t('找不到「{0}」', '$& {1}')).toBe('找不到「$& {1}」');
  });

  it('依瀏覽器的語言順序選語言，都不支援時用英文', () => {
    expect(detectLocale(['zh-TW', 'en'])).toBe('zh');
    expect(detectLocale(['fr-FR', 'ja-JP', 'en'])).toBe('ja');
    expect(detectLocale(['ko'])).toBe('ko');
    expect(detectLocale(['de-DE'])).toBe('en');
    expect(detectLocale([])).toBe('en');
  });

  it('贊助連結：中文用 Portaly，其他語言用 Ko-fi', () => {
    expect(new URL(sponsorUrl('zh')).hostname).toBe('portaly.cc');
    for (const locale of ['en', 'ja', 'ko'] as const) expect(new URL(sponsorUrl(locale)).hostname).toBe('ko-fi.com');
  });
});
