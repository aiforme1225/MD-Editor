import { afterEach, describe, expect, it } from 'vitest';
import { loadGis } from '../../src/auth/google';

/** 最小的 document／window 替身：記下插入的 <script>，由測試決定載入成功或失敗 */
interface FakeScript {
  src: string;
  async: boolean;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  removed: boolean;
  remove(): void;
}
const scripts: FakeScript[] = [];
const g = globalThis as unknown as { document?: unknown; window?: { google?: unknown } };
g.window = {};
g.document = {
  createElement: (): FakeScript => ({
    src: '',
    async: false,
    onload: null,
    onerror: null,
    removed: false,
    remove() {
      this.removed = true;
    },
  }),
  head: { append: (script: FakeScript) => void scripts.push(script) },
};

afterEach(() => {
  scripts.length = 0;
});

describe('loadGis（第 5 批審查）', () => {
  it('第一次載入失敗後，下一次呼叫會重新載入（不會一直沿用失敗的結果）', async () => {
    const first = loadGis();
    expect(scripts).toHaveLength(1);
    scripts[0]?.onerror?.();
    await expect(first).rejects.toThrow('無法載入 Google 登入元件');
    // 失敗的 <script> 被拿掉
    expect(scripts[0]?.removed).toBe(true);

    const oauth2 = { initTokenClient: () => null };
    const second = loadGis();
    expect(scripts).toHaveLength(2);
    (g.window as { google?: unknown }).google = { accounts: { oauth2 } };
    scripts[1]?.onload?.();
    await expect(second).resolves.toBe(oauth2);
    // 成功之後沿用同一個結果，不再插入新的 <script>
    await expect(loadGis()).resolves.toBe(oauth2);
    expect(scripts).toHaveLength(2);
  });
});
