import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_TIMEOUT, type ChannelLike, TabCoordinator } from '../../src/sync/tab-coordinator';

/** 模擬同一個瀏覽器裡的分頁：訊息送給除了自己以外的所有頻道 */
function bus() {
  const channels: { listeners: ((event: { data: unknown }) => void)[] }[] = [];
  const make = (): ChannelLike => {
    const self = { listeners: [] as ((event: { data: unknown }) => void)[] };
    channels.push(self);
    return {
      postMessage: (message) => {
        for (const other of channels) {
          if (other !== self) queueMicrotask(() => other.listeners.forEach((listener) => listener({ data: message })));
        }
      },
      addEventListener: (_type, listener) => self.listeners.push(listener),
      close: () => undefined,
    };
  };
  return make;
}

describe('TabCoordinator（規格書 6.8）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('沒有其他分頁在編輯：可以編輯', async () => {
    const channel = bus();
    const tab = new TabCoordinator('f1', { channel: channel(), tabId: 'a', onTakenOver: () => undefined });
    const asked = tab.ask();
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT);
    expect(await asked).toBe(false);
  });

  it('另一個分頁正在編輯同一篇：後開的分頁先唯讀', async () => {
    const channel = bus();
    const first = new TabCoordinator('f1', { channel: channel(), tabId: 'a', onTakenOver: () => undefined });
    first.setEditing(true);
    const second = new TabCoordinator('f1', { channel: channel(), tabId: 'b', onTakenOver: () => undefined });
    const asked = second.ask();
    await vi.advanceTimersByTimeAsync(0);
    expect(await asked).toBe(true);
  });

  it('另一個分頁開的是別篇筆記：不影響', async () => {
    const channel = bus();
    const first = new TabCoordinator('f1', { channel: channel(), tabId: 'a', onTakenOver: () => undefined });
    first.setEditing(true);
    const second = new TabCoordinator('f2', { channel: channel(), tabId: 'b', onTakenOver: () => undefined });
    const asked = second.ask();
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT);
    expect(await asked).toBe(false);
  });

  it('另一個分頁是唯讀的：不算正在編輯', async () => {
    const channel = bus();
    const first = new TabCoordinator('f1', { channel: channel(), tabId: 'a', onTakenOver: () => undefined });
    first.setEditing(false);
    const second = new TabCoordinator('f1', { channel: channel(), tabId: 'b', onTakenOver: () => undefined });
    const asked = second.ask();
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT);
    expect(await asked).toBe(false);
  });

  it('改在這裡編輯：原本的分頁收到通知改成唯讀', async () => {
    const channel = bus();
    const taken = vi.fn();
    const first = new TabCoordinator('f1', { channel: channel(), tabId: 'a', onTakenOver: taken });
    first.setEditing(true);
    const second = new TabCoordinator('f1', { channel: channel(), tabId: 'b', onTakenOver: () => undefined });
    second.takeOver();
    await vi.advanceTimersByTimeAsync(0);
    expect(taken).toHaveBeenCalledTimes(1);
    // 原本的分頁已經不是編輯中：第三個分頁詢問時，只有第二個分頁回答
    const third = new TabCoordinator('f1', { channel: channel(), tabId: 'c', onTakenOver: () => undefined });
    const asked = third.ask();
    await vi.advanceTimersByTimeAsync(0);
    expect(await asked).toBe(true);
  });

  it('瀏覽器不支援 BroadcastChannel：不協調', async () => {
    const tab = new TabCoordinator('f1', { channel: null, tabId: 'a', onTakenOver: () => undefined });
    expect(await tab.ask()).toBe(false);
  });

  it('兩個分頁幾乎同時開同一篇：只有後開的唯讀（不會兩邊都能編輯，也不會兩邊都唯讀）', async () => {
    const channel = bus();
    let clock = 1000;
    const now = () => clock;
    const first = new TabCoordinator('f1', { channel: channel(), tabId: 'a', now, onTakenOver: () => undefined });
    const second = new TabCoordinator('f1', { channel: channel(), tabId: 'b', now, onTakenOver: () => undefined });
    // 編輯器一掛載就標成可編輯（還在等回答）
    first.setEditing(true);
    second.setEditing(true);
    const askedFirst = first.ask();
    clock = 1050;
    const askedSecond = second.ask();
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT);
    expect(await askedFirst).toBe(false);
    expect(await askedSecond).toBe(true);
  });

  it('同一時間開始詢問：用分頁代號決定，結果一樣只有一個唯讀', async () => {
    const channel = bus();
    const now = () => 1000;
    const first = new TabCoordinator('f1', { channel: channel(), tabId: 'a', now, onTakenOver: () => undefined });
    const second = new TabCoordinator('f1', { channel: channel(), tabId: 'b', now, onTakenOver: () => undefined });
    first.setEditing(true);
    second.setEditing(true);
    const answers = await Promise.all([first.ask(), second.ask(), vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT)]);
    expect(answers.slice(0, 2).filter(Boolean)).toHaveLength(1);
  });
});
