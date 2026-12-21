/**
 * 快捷鍵一覽（Ctrl+/）：內容要和規格書附錄 C 一致，歡迎畫面列的都在一覽裡。
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isShortcutsKey, SHORTCUT_GROUPS, WELCOME_SHORTCUTS } from '../../src/ui/shortcuts';

const SPEC = new URL('../../規格書.md', import.meta.url);

/** 一覽裡出現過的所有按法，寫成 Ctrl+O 這種格式 */
const listed = new Set(SHORTCUT_GROUPS.flatMap((group) => group.items.flatMap((item) => [item.keys, ...(item.alt ? [item.alt] : [])]).map((keys) => keys.join('+'))));

describe('快捷鍵一覽', () => {
  // 規格書是內部文件，公開版的 repo 沒有這個檔案：找不到時略過這一項
  it.skipIf(!existsSync(SPEC))('規格書附錄 C 的每個快捷鍵都列在一覽裡', () => {
    const spec = readFileSync(SPEC, 'utf8');
    const section = spec.slice(spec.indexOf('## 附錄 C'));
    // 表格第一欄：「Ctrl+F／Ctrl+H」「Ctrl+Alt+→／Ctrl+Alt+←」拆開；Ctrl+Click 在一覽裡寫成「Ctrl+點連結」
    const keys = [...section.matchAll(/^\| ([^|]+) \| [^|]+ \|$/gm)]
      .map((match) => match[1]!.trim())
      .filter((cell) => cell !== '快捷鍵' && !cell.startsWith('---'))
      .flatMap((cell) => cell.split('／'))
      .map((key) => key.replace('Ctrl+Click', 'Ctrl+點連結'));
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((key) => !listed.has(key))).toEqual([]);
  });

  it('歡迎畫面列的常用快捷鍵都在一覽裡，最後一項是 Ctrl+/', () => {
    for (const item of WELCOME_SHORTCUTS) expect(listed.has(item.keys.join('+'))).toBe(true);
    expect(WELCOME_SHORTCUTS.at(-1)?.keys).toEqual(['Ctrl', '/']);
  });

  it('Ctrl+/、Ctrl+?、Cmd+/ 打開一覽；Ctrl+Alt+/ 或單按 / 不算', () => {
    const key = (key: string, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) =>
      isShortcutsKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods });
    expect(key('/', { ctrlKey: true })).toBe(true);
    expect(key('?', { ctrlKey: true })).toBe(true);
    expect(key('/', { metaKey: true })).toBe(true);
    expect(key('/', { ctrlKey: true, altKey: true })).toBe(false);
    expect(key('/')).toBe(false);
  });
});
