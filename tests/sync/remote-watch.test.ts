import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compareRemote, POLL_INTERVAL, RemoteWatch } from '../../src/sync/remote-watch';

describe('compareRemote', () => {
  it('內容相同（只有改名等造成 version 增加）', () => {
    expect(compareRemote({ md5Checksum: 'a', version: '5' }, { md5Checksum: 'a', version: '7' })).toBe('same');
  });

  it('被別的裝置改過', () => {
    expect(compareRemote({ md5Checksum: 'a', version: '5' }, { md5Checksum: 'b', version: '6' })).toBe('changed');
  });

  it('查到的比基準還舊（查詢途中自己剛存檔）：忽略', () => {
    expect(compareRemote({ md5Checksum: 'b', version: '6' }, { md5Checksum: 'a', version: '5' })).toBe('stale');
  });

  it('沒有 version 時只比 md5', () => {
    expect(compareRemote({ md5Checksum: 'a' }, { md5Checksum: 'b' })).toBe('changed');
    expect(compareRemote({}, { md5Checksum: 'b' })).toBe('same');
  });
});

describe('RemoteWatch（F-CONF-3）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('每 30 秒檢查一次；分頁在背景時不檢查', async () => {
    let visible = true;
    const check = vi.fn(() => Promise.resolve());
    const watch = new RemoteWatch({ check, isVisible: () => visible });
    watch.start();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
    expect(check).toHaveBeenCalledTimes(1);
    visible = false;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL * 3);
    expect(check).toHaveBeenCalledTimes(1);
    watch.stop();
    visible = true;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL * 3);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('同時只有一個檢查；錯誤不會往外丟', async () => {
    let finish: () => void = () => undefined;
    const check = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const watch = new RemoteWatch({ check, isVisible: () => true });
    const first = watch.checkNow();
    await watch.checkNow();
    expect(check).toHaveBeenCalledTimes(1);
    finish();
    await first;
    const failing = new RemoteWatch({ check: () => Promise.reject(new Error('離線')), isVisible: () => true });
    await expect(failing.checkNow()).resolves.toBeUndefined();
  });
});
