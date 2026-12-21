/**
 * 使用說明頁（/help）要顯示的說明書：每種語言一份 Markdown，建置時用 `?raw` 打包，只下載目前語言的那一份。
 * 四份的章節編號要相同（App 內的連結用編號跳轉，例如 `/help#3`），tests/ui/help-doc.test.ts 會檢查。
 */
import { getLocale, type Locale } from '../i18n';

const MANUALS: Record<Locale, () => Promise<{ default: string }>> = {
  zh: () => import('../../使用說明書.md?raw'),
  en: () => import('../../docs/en/user-guide.md?raw'),
  ja: () => import('../../docs/ja/user-guide.md?raw'),
  ko: () => import('../../docs/ko/user-guide.md?raw'),
};

export async function loadManual(locale: Locale = getLocale()): Promise<string> {
  return (await MANUALS[locale]()).default;
}
