/**
 * 介面語言（規格書 F-I18N）：繁體中文、英文、日文、韓文。
 *
 * 作法：程式裡直接寫繁體中文原文，用 `t()` 包起來；其他語言是「中文原文 → 譯文」的對照表（en.ts、ja.ts、ko.ts）。
 * - 中文不用載入對照表；其他語言只下載自己的那一份
 * - 對照表裡找不到的文字會顯示中文原文，不會壞掉（tests/i18n 會檢查每一句都有翻譯）
 * - 變動的部分寫成 `{0}`、`{1}`：`t('已儲存 {0}', time)`
 * - 英文的單複數：譯文可以寫 `{0|note|notes}`，參數是 1 時用前面的，否則用後面的
 *
 * 語言在畫面出現之前就決定好（main.ts 先等 initLocale 完成才載入 App），所以模組最上層的常數也能用 `t()`。
 * 換語言時重新載入頁面（setLocale），不在畫面上逐一更新，免得新舊語言混在一起。
 *
 * 只放介面文字。筆記內容、檔名、Vault 裡的任何東西都不翻譯。
 */

export type Locale = 'zh' | 'en' | 'ja' | 'ko';
export type Dictionary = Readonly<Record<string, string>>;

/** 語言選單的項目：名稱一律用該語言自己的寫法，看不懂目前語言的人也找得到 */
export const LOCALES: readonly { value: Locale; name: string }[] = [
  { value: 'zh', name: '繁體中文' },
  { value: 'en', name: 'English' },
  { value: 'ja', name: '日本語' },
  { value: 'ko', name: '한국어' },
];

/** 選過的語言存在這台裝置的瀏覽器（和 prefs.ts 相同的前綴，登出時會一起清除） */
const STORAGE_KEY = 'md-editor:language';

/** 給 <html lang> 用：瀏覽器依此選擇字型、斷行與螢幕閱讀器的語音 */
const HTML_LANG: Record<Locale, string> = { zh: 'zh-Hant', en: 'en', ja: 'ja', ko: 'ko' };
/** 給日期、時間、數字格式用 */
const DATE_LOCALE: Record<Locale, string> = { zh: 'zh-TW', en: 'en-US', ja: 'ja-JP', ko: 'ko-KR' };

/** 各語言的對照表：需要時才下載 */
const LOADERS: Record<Exclude<Locale, 'zh'>, () => Promise<{ default: Dictionary }>> = {
  en: () => import('./en'),
  ja: () => import('./ja'),
  ko: () => import('./ko'),
};

let current: Locale = 'zh';
let dictionary: Dictionary | null = null;

function isLocale(value: unknown): value is Locale {
  return LOCALES.some((item) => item.value === value);
}

/** 依瀏覽器的語言順序，選第一個有支援的；都沒有時用英文 */
export function detectLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const code = language.toLowerCase().split('-')[0];
    if (isLocale(code)) return code;
  }
  return 'en';
}

function storedLocale(): Locale | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

/** 套用指定的語言（載入對照表）；下載失敗時改用中文，App 照常能用 */
export async function loadLocale(locale: Locale): Promise<void> {
  try {
    dictionary = locale === 'zh' ? null : (await LOADERS[locale]()).default;
    current = locale;
  } catch {
    dictionary = null;
    current = 'zh';
  }
}

/** App 啟動時呼叫一次：使用者選過的語言優先，沒選過就依瀏覽器的語言 */
export async function initLocale(): Promise<void> {
  await loadLocale(storedLocale() ?? detectLocale(navigator.languages ?? [navigator.language]));
  document.documentElement.lang = HTML_LANG[current];
}

/** 記住選擇的語言並重新載入頁面。編輯器要先把筆記存好再呼叫（NoteEditor.svelte 的 changeLanguage） */
export function setLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // 瀏覽器禁止網站資料：記不住，重新載入後回到瀏覽器的語言
  }
  location.reload();
}

/** 目前的介面語言 */
export function getLocale(): Locale {
  return current;
}

/** toLocaleString、toLocaleDateString 等的語言參數 */
export function dateLocale(): string {
  return DATE_LOCALE[current];
}

/** `{0}` 或 `{0|單數|複數}` */
const PLACEHOLDER = /\{(\d)(?:\|([^|{}]*)\|([^|{}]*))?\}/g;

/** 取得目前語言的文字；text 是繁體中文原文 */
export function t(text: string, ...args: unknown[]): string {
  const message = dictionary?.[text] ?? text;
  if (args.length === 0) return message;
  return message.replace(PLACEHOLDER, (_match, index: string, one?: string, many?: string) => {
    const value = String(args[Number(index)] ?? '');
    return one === undefined ? value : value === '1' ? one : (many ?? '');
  });
}
