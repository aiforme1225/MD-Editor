/**
 * 贊助連結（F-UI-16）：中文介面連到 Portaly（台灣付款方式），其他語言連到 Ko-fi。
 * 連結一律在新分頁開啟，不帶任何參數（不傳送筆記、帳號或使用情形）。
 * 自己架站的人可以在這裡換成自己的連結；GitHub 專案頁的按鈕在 .github/FUNDING.yml。
 */
import { getLocale, type Locale } from '../i18n';

const PORTALY = 'https://portaly.cc/aiforme1225/support';
const KOFI = 'https://ko-fi.com/aiforme1225';

export function sponsorUrl(locale: Locale = getLocale()): string {
  return locale === 'zh' ? PORTALY : KOFI;
}
