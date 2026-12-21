import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkerParser } from '../../src/index/parser-client';

/** 假的 Worker：收到訊息不回答，測試時手動觸發錯誤 */
class SilentWorker {
  static last: SilentWorker | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  constructor() {
    SilentWorker.last = this;
  }
  postMessage(): void {}
  terminate(): void {}
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Worker 解析（第 4 批審查）', () => {
  it('Worker 出錯：等待中的請求立刻改在目前的執行緒解析，不用等 10 秒', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', SilentWorker);
    const { parse } = createWorkerParser();
    const result = parse([{ id: 'a', text: '# 標題\n[[連結]]' }]);
    SilentWorker.last?.onerror?.(new Event('error'));
    // 不推進計時器：不是靠 10 秒逾時
    const metas = await result;
    expect(metas.get('a')?.links.map((link) => link.path)).toEqual(['連結']);
  });

  it('關閉時還在等的請求也會完成（不會永遠卡住）', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', SilentWorker);
    const { parse, dispose } = createWorkerParser();
    const result = parse([{ id: 'b', text: '#標籤' }]);
    dispose();
    expect((await result).get('b')?.tags).toEqual(['標籤']);
  });
});
