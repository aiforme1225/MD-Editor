import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Autosave, type SaveOutcome, type SaveStatus } from '../../src/sync/autosave';

interface Call {
  text: string;
  confirmed: boolean;
  resolve: (outcome: SaveOutcome) => void;
}

function setup(initial = '原文') {
  const calls: Call[] = [];
  const statuses: SaveStatus['kind'][] = [];
  const autosave = new Autosave(initial, {
    save: (text, { confirmed }) => new Promise((resolve) => calls.push({ text, confirmed, resolve })),
    onStatus: (status) => statuses.push(status.kind),
  });
  return { autosave, calls, statuses, last: () => statuses.at(-1) };
}

/** 讓 await 中的 promise 繼續執行 */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('Autosave（F-SAVE-1～8）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('停止輸入 1 秒後存檔', async () => {
    const { autosave, calls } = setup();
    autosave.edit('原文A');
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((c) => c.text)).toEqual(['原文A']);
  });

  it('連續輸入時最多 5 秒存一次', async () => {
    const { autosave, calls } = setup();
    for (let i = 0; i < 12; i++) {
      autosave.edit(`原文${i}`);
      await vi.advanceTimersByTimeAsync(500);
    }
    // 第一次修改後 5 秒，即使還在打字也會存
    expect(calls.map((c) => c.text)).toEqual(['原文9']);
  });

  it('改回和 Drive 上一樣的內容：不存檔，狀態回到已儲存', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('原文A');
    autosave.edit('原文');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(0);
    expect(last()).toBe('saved');
  });

  it('同時只有一個寫入；寫入期間的修改合併成下一次（F-SAVE-3）', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    autosave.edit('AB');
    autosave.edit('ABC');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);

    calls[0]?.resolve({ kind: 'saved' });
    await settle();
    expect(last()).toBe('saving');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls.map((c) => c.text)).toEqual(['A', 'ABC']);

    calls[1]?.resolve({ kind: 'saved' });
    await settle();
    expect(last()).toBe('saved');
    expect(autosave.hasUnsavedChanges).toBe(false);
  });

  it('Ctrl+S 立即存檔', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    autosave.saveNow();
    await settle();
    expect(calls.map((c) => c.text)).toEqual(['A']);
  });

  it('選字中不存檔，選字結束後才開始計時 1 秒（F-SAVE-8）', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    autosave.setComposing(true);
    autosave.edit('A注');
    await vi.advanceTimersByTimeAsync(10000);
    expect(calls).toHaveLength(0);

    autosave.edit('A注音');
    autosave.setComposing(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((c) => c.text)).toEqual(['A注音']);
  });

  it('選字中按 Ctrl+S 也不存', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    autosave.setComposing(true);
    autosave.saveNow();
    await settle();
    expect(calls).toHaveLength(0);
  });

  it('失敗時重試，間隔 1、2、4 秒逐次加倍（F-SAVE-5）', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'error', message: '500' });
    await settle();
    expect(last()).toBe('retrying');

    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    calls[1]?.resolve({ kind: 'error', message: '500' });
    await settle();

    await vi.advanceTimersByTimeAsync(1999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);

    calls[2]?.resolve({ kind: 'saved' });
    await settle();
    expect(last()).toBe('saved');
  });

  it('離線：顯示離線，網路恢復後立刻重試（F-OFF-3）', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'offline' });
    await settle();
    expect(last()).toBe('offline');

    autosave.online();
    await settle();
    expect(calls).toHaveLength(2);
  });

  it('衝突：暫停自動儲存，之後的修改都不寫入（S-15）', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'conflict' });
    await settle();
    expect(last()).toBe('conflict');

    autosave.edit('AB');
    autosave.saveNow();
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(1);
    expect(autosave.hasUnsavedChanges).toBe(true);
  });

  it('衝突處理後恢復：以新的基準內容繼續存檔', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'conflict' });
    await settle();

    autosave.resume('遠端版本');
    await settle();
    expect(calls.map((c) => c.text)).toEqual(['A', 'A']);
  });

  it('防誤清空：暫停並等待確認，確認後以 confirmed 存檔（S-14）', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'confirm', reason: 'emptied', removedRatio: 1 });
    await settle();
    expect(last()).toBe('confirm');

    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(1);

    autosave.confirmAndSave();
    await settle();
    expect(calls[1]).toMatchObject({ text: '', confirmed: true });
  });

  it('等待確認時繼續編輯：恢復自動儲存（存檔時會再檢查一次）', async () => {
    const { autosave, calls } = setup();
    autosave.edit('');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'confirm', reason: 'emptied', removedRatio: 1 });
    await settle();

    autosave.edit('原文補回來');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[1]).toMatchObject({ text: '原文補回來', confirmed: false });
  });

  it('登入過期：暫停，重新登入後恢復', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'unauthorized' });
    await settle();
    expect(last()).toBe('unauthorized');

    autosave.resume();
    await settle();
    expect(calls).toHaveLength(2);
  });

  describe('還原未上傳的草稿（F-OFF-4）', () => {
    it('Drive 沒變：暫停等使用者決定，不會自己存檔', async () => {
      const { autosave, calls, last } = setup();
      autosave.restore('草稿內容', 'draft');
      expect(last()).toBe('draft');
      expect(autosave.hasUnsavedChanges).toBe(true);
      await vi.advanceTimersByTimeAsync(10000);
      autosave.saveNow();
      await settle();
      expect(calls).toHaveLength(0);
    });

    it('按「存回 Drive」：存檔', async () => {
      const { autosave, calls } = setup();
      autosave.restore('草稿內容', 'draft');
      autosave.resume();
      await settle();
      expect(calls.map((c) => c.text)).toEqual(['草稿內容']);
    });

    it('直接繼續編輯：視為要保留，恢復自動儲存', async () => {
      const { autosave, calls } = setup();
      autosave.restore('草稿內容', 'draft');
      autosave.edit('草稿內容！');
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls.map((c) => c.text)).toEqual(['草稿內容！']);
    });

    it('Drive 也被改過：當成衝突，繼續編輯也不存檔', async () => {
      const { autosave, calls, last } = setup();
      autosave.restore('草稿內容', 'conflict');
      expect(last()).toBe('conflict');
      autosave.edit('草稿內容！');
      await vi.advanceTimersByTimeAsync(10000);
      expect(calls).toHaveLength(0);
      expect(last()).toBe('conflict');
    });

    it('捨棄（改用 Drive 上的版本）：回到已儲存', () => {
      const { autosave, last } = setup();
      autosave.restore('草稿內容', 'draft');
      autosave.edit('原文');
      autosave.resume('原文');
      expect(last()).toBe('saved');
      expect(autosave.hasUnsavedChanges).toBe(false);
    });
  });

  describe('背景偵測遠端變更用（F-CONF-4、F-CONF-5）', () => {
    it('isIdle：有未存修改、寫入中、暫停時都不是閒置', async () => {
      const { autosave, calls } = setup();
      expect(autosave.isIdle).toBe(true);
      autosave.edit('原文A');
      expect(autosave.isIdle).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(autosave.isSaving).toBe(true);
      calls[0]?.resolve({ kind: 'saved' });
      await settle();
      expect(autosave.isIdle).toBe(true);
    });

    it('存檔失敗等待重試時不是閒置', async () => {
      const { autosave, calls } = setup();
      autosave.edit('原文A');
      await vi.advanceTimersByTimeAsync(1000);
      calls[0]?.resolve({ kind: 'offline' });
      await settle();
      expect(autosave.isIdle).toBe(false);
    });

    it('conflict：暫停自動儲存，也取消等待中的重試', async () => {
      const { autosave, calls, last } = setup();
      autosave.edit('原文A');
      await vi.advanceTimersByTimeAsync(1000);
      calls[0]?.resolve({ kind: 'offline' });
      await settle();
      autosave.conflict();
      expect(last()).toBe('conflict');
      await vi.advanceTimersByTimeAsync(120000);
      expect(calls).toHaveLength(1);
    });

    it('rebase：載入遠端版本後，編輯器內容和它一樣就不存檔', async () => {
      const { autosave, calls, last } = setup();
      autosave.rebase('遠端的新版本');
      autosave.edit('遠端的新版本');
      await vi.advanceTimersByTimeAsync(10000);
      expect(calls).toHaveLength(0);
      expect(last()).toBe('saved');
    });
  });

  it('blocked：不能存檔、重試也沒用時暫停，不會一直重試', async () => {
    const { autosave, calls, last } = setup();
    autosave.edit('新內容');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'blocked', message: '同一個資料夾已有同名檔案' });
    await settle();
    expect(last()).toBe('blocked');
    autosave.edit('新內容！');
    await vi.advanceTimersByTimeAsync(120000);
    expect(calls).toHaveLength(1);
  });

  it('Ctrl+S 遇到寫入中：等它結束再存之後的修改，回傳的 Promise 在存完時完成（規格書 6.8 接手前先存好）', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    autosave.edit('AB');
    let done = false;
    void autosave.saveNow().then(() => (done = true));
    await settle();
    expect(calls).toHaveLength(1);
    calls[0]?.resolve({ kind: 'saved' });
    await settle();
    expect(calls.map((c) => c.text)).toEqual(['A', 'AB']);
    expect(done).toBe(false);
    calls[1]?.resolve({ kind: 'saved' });
    await settle();
    expect(done).toBe(true);
    expect(autosave.hasUnsavedChanges).toBe(false);
  });

  it('關閉後，寫入中的那一次失敗不再重試、成功也不再排下一次', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    autosave.edit('AB');
    autosave.dispose();
    calls[0]?.resolve({ kind: 'offline' });
    await vi.advanceTimersByTimeAsync(120000);
    expect(calls).toHaveLength(1);
  });

  it('離線時繼續打字：重試計時器不會越疊越多', async () => {
    const { autosave, calls } = setup();
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'offline' });
    await vi.advanceTimersByTimeAsync(1000);
    // 第一次重試也失敗：下一次重試在 2 秒後
    calls[1]?.resolve({ kind: 'offline' });
    await settle();
    // 重試還在等時又打字，打字排的存檔（1 秒後）先到，也失敗
    autosave.edit('AB');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(3);
    calls[2]?.resolve({ kind: 'offline' });
    await settle();
    // 原本那個 2 秒的重試已經取消，只剩新的一個（4 秒後），不會多送
    await vi.advanceTimersByTimeAsync(3999);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(4);
  });

  it('確認後存檔失敗、重試前又改了內容：重試不沿用「已確認」（S-14）', async () => {
    const { autosave, calls } = setup('很長的原文很長的原文很長的原文');
    autosave.edit('很');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'confirm', reason: 'large-deletion', removedRatio: 0.9 });
    await settle();
    autosave.confirmAndSave();
    await settle();
    expect(calls[1]?.confirmed).toBe(true);
    calls[1]?.resolve({ kind: 'offline' });
    await settle();
    // 重試（1 秒後）之前又全部刪掉：重試的計時器比打字排的存檔先到，存的是新內容
    autosave.edit('');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(3);
    const retry = calls.at(-1);
    expect(retry?.text).toBe('');
    expect(retry?.confirmed).toBe(false);
  });

  it('isPaused：衝突等暫停時為 true，處理完恢復後為 false（換筆記時不用白等）', async () => {
    const { autosave, calls } = setup();
    expect(autosave.isPaused).toBe(false);
    autosave.edit('A');
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]?.resolve({ kind: 'conflict' });
    await settle();
    expect(autosave.isPaused).toBe(true);
    autosave.resume('原文');
    expect(autosave.isPaused).toBe(false);
  });
});
