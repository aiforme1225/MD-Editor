/**
 * 自動儲存（規格書 F-SAVE-1～F-SAVE-8）。
 *
 * - 停止輸入 1 秒後存檔；連續輸入時最多每 5 秒存一次（F-SAVE-1）
 * - Ctrl+S 立即存檔（F-SAVE-2）
 * - 同時只有一個寫入請求；寫入期間的新修改合併成下一次寫入（F-SAVE-3）
 * - 失敗時自動重試，間隔 1、2、4、8…秒，最多 60 秒（F-SAVE-5）
 * - 中文輸入法選字中延後存檔，選字結束後才開始計時（F-SAVE-8）
 * - 衝突、登入過期、需要確認（防誤清空）時暫停自動儲存，等使用者處理（S-14、S-15）
 * - 開檔時還原了上次未上傳的草稿：暫停到使用者決定存回或捨棄（F-OFF-4）；繼續編輯視為要保留
 *
 * 實際的寫入由 save() 負責（含存檔前安全檢查），這裡只管「什麼時候存」與狀態。
 */

export const IDLE_DELAY = 1000;
export const MAX_DELAY = 5000;
const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000, 32000, 60000];

export type SaveOutcome =
  | { kind: 'saved' }
  | { kind: 'unchanged' }
  | { kind: 'conflict' }
  | { kind: 'confirm'; reason: 'emptied' | 'large-deletion'; removedRatio: number }
  | { kind: 'unauthorized' }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
  /** 不能存檔、重試也沒用（例如新筆記的檔名已被使用）：暫停，等使用者處理 */
  | { kind: 'blocked'; message: string };

export type SaveStatus =
  | { kind: 'saved' }
  /** 有修改，等待存檔或存檔中 */
  | { kind: 'saving' }
  | { kind: 'offline' }
  | { kind: 'retrying'; message: string; retryInMs: number }
  | { kind: 'conflict' }
  | { kind: 'unauthorized' }
  | { kind: 'confirm'; reason: 'emptied' | 'large-deletion'; removedRatio: number }
  /** 已還原上次未上傳的草稿，等使用者決定存回或捨棄 */
  | { kind: 'draft' }
  | { kind: 'blocked'; message: string };

type PauseReason = 'conflict' | 'unauthorized' | 'confirm' | 'draft' | 'blocked';

type Timer = ReturnType<typeof setTimeout>;

export interface AutosaveOptions {
  save: (text: string, options: { confirmed: boolean }) => Promise<SaveOutcome>;
  onStatus: (status: SaveStatus) => void;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

export class Autosave {
  private latest: string | null = null;
  private lastSaved: string;
  private idleTimer: Timer | null = null;
  private maxTimer: Timer | null = null;
  private retryTimer: Timer | null = null;
  private retryCount = 0;
  private inFlight = false;
  /** 正在進行的寫入（saveNow 要等它結束，才能把之後的修改也存進去） */
  private current: Promise<void> | null = null;
  /** 已關閉（切換筆記、離開）：寫入中的那一次結束後不再排下一次存檔或重試 */
  private disposed = false;
  private composing = false;
  /** 衝突、登入過期、等待確認、還原草稿時暫停 */
  private paused: PauseReason | null = null;
  private readonly setTimer: (fn: () => void, ms: number) => Timer;
  private readonly clearTimer: (timer: Timer) => void;

  constructor(
    initialText: string,
    private readonly options: AutosaveOptions,
  ) {
    this.lastSaved = initialText;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer));
  }

  /** 是否有還沒存回 Drive 的修改（關閉分頁前警告用，F-SAVE-6） */
  get hasUnsavedChanges(): boolean {
    return this.latest !== null && this.latest !== this.lastSaved;
  }

  /** 沒有未存的修改、沒有寫入或重試中、沒有暫停：這時載入遠端的新版本不會蓋掉任何東西（F-CONF-4） */
  get isIdle(): boolean {
    return !this.hasUnsavedChanges && !this.inFlight && !this.retryTimer && !this.paused;
  }

  /** 暫停中（衝突、登入過期、等待確認、還原草稿、blocked）：要等使用者處理，Ctrl+S 也不會存 */
  get isPaused(): boolean {
    return this.paused !== null;
  }

  /** 正在寫入 Drive */
  get isSaving(): boolean {
    return this.inFlight;
  }

  /** 背景偵測到遠端被改過、本機也有未存的修改：暫停自動儲存（F-CONF-5） */
  conflict(): void {
    this.paused = 'conflict';
    this.clearSchedule();
    if (this.retryTimer) this.clearTimer(this.retryTimer);
    this.retryTimer = null;
    this.options.onStatus({ kind: 'conflict' });
  }

  /** 載入了遠端的新版本：之後以它作為「已存回 Drive 的內容」 */
  rebase(text: string): void {
    this.lastSaved = text;
  }

  /** 編輯器內容改變時呼叫 */
  edit(text: string): void {
    this.latest = text;
    // 等待確認（防誤清空）或還原草稿後繼續編輯：恢復自動儲存，存檔時會再檢查一次
    if (this.paused === 'confirm' || this.paused === 'draft') this.paused = null;
    if (text === this.lastSaved) {
      this.clearSchedule();
      if (!this.inFlight && !this.paused) this.options.onStatus({ kind: 'saved' });
      return;
    }
    if (this.paused) return;
    this.options.onStatus({ kind: 'saving' });
    this.schedule();
  }

  /** 輸入法選字開始／結束（F-SAVE-8） */
  setComposing(composing: boolean): void {
    this.composing = composing;
    if (composing) {
      this.clearSchedule();
    } else if (this.hasUnsavedChanges && !this.paused) {
      this.schedule();
    }
  }

  /**
   * 開檔時還原了未上傳的草稿：編輯器內容是 text，但先不存檔，
   * 等使用者決定（'draft'），或 Drive 上的版本也改過時當成衝突（'conflict'）
   */
  restore(text: string, reason: 'draft' | 'conflict'): void {
    this.latest = text;
    this.paused = reason;
    this.clearSchedule();
    this.options.onStatus({ kind: reason });
  }

  /**
   * Ctrl+S：立即存檔（F-SAVE-2）。回傳的 Promise 在這次存檔結束時完成；
   * 正在寫入時先等它結束，再把之後的修改也存進去（別的分頁接手前「先存好」要靠這個，規格書 6.8）
   */
  async saveNow(): Promise<void> {
    if (this.paused || this.composing || this.disposed) return;
    if (this.current) await this.current;
    await this.flush(false);
  }

  /** 使用者在防誤清空的確認中按「仍要存回」（S-14） */
  confirmAndSave(): void {
    this.paused = null;
    void this.flush(true);
  }

  /** 衝突處理完、重新登入後，恢復自動儲存 */
  resume(baseText?: string): void {
    if (baseText !== undefined) this.lastSaved = baseText;
    this.paused = null;
    if (this.hasUnsavedChanges) {
      this.options.onStatus({ kind: 'saving' });
      void this.flush(false);
    } else {
      this.options.onStatus({ kind: 'saved' });
    }
  }

  /** 網路恢復時立刻重試（F-OFF-3） */
  online(): void {
    if (this.retryTimer && !this.paused) {
      this.clearTimer(this.retryTimer);
      this.retryTimer = null;
      void this.flush(false);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearSchedule();
    this.clearRetry();
  }

  private schedule(): void {
    if (this.composing || this.disposed) return;
    if (this.idleTimer) this.clearTimer(this.idleTimer);
    this.idleTimer = this.setTimer(() => void this.flush(false), IDLE_DELAY);
    // 連續輸入時不會一直延後：從第一次修改起最多 5 秒就存
    this.maxTimer ??= this.setTimer(() => void this.flush(false), MAX_DELAY);
  }

  private clearRetry(): void {
    if (this.retryTimer) this.clearTimer(this.retryTimer);
    this.retryTimer = null;
  }

  private clearSchedule(): void {
    if (this.idleTimer) this.clearTimer(this.idleTimer);
    if (this.maxTimer) this.clearTimer(this.maxTimer);
    this.idleTimer = null;
    this.maxTimer = null;
  }

  private flush(confirmed: boolean): Promise<void> {
    this.clearSchedule();
    if (this.inFlight || this.composing || this.paused || this.disposed) return Promise.resolve();
    // 現在就要存：等待中的重試不用再跑（否則失敗時會多出一個沒人管的重試計時器）
    this.clearRetry();
    const text = this.latest;
    if (text === null || text === this.lastSaved) return Promise.resolve();
    const run = this.write(text, confirmed).finally(() => (this.current = null));
    this.current = run;
    return run;
  }

  private async write(text: string, confirmed: boolean): Promise<void> {
    this.inFlight = true;
    this.options.onStatus({ kind: 'saving' });
    let outcome: SaveOutcome;
    try {
      outcome = await this.options.save(text, { confirmed });
    } catch (error) {
      outcome = { kind: 'error', message: error instanceof Error ? error.message : String(error) };
    }
    this.inFlight = false;
    // 寫入期間已關閉：不再排下一次存檔、重試，也不更新已經不在畫面上的狀態
    if (this.disposed) return;

    switch (outcome.kind) {
      case 'saved':
      case 'unchanged':
        this.lastSaved = text;
        this.retryCount = 0;
        if (this.hasUnsavedChanges) {
          // 寫入期間又有新修改：接著存下一次（F-SAVE-3）
          this.options.onStatus({ kind: 'saving' });
          this.schedule();
        } else {
          this.options.onStatus({ kind: 'saved' });
        }
        return;
      case 'conflict':
        this.paused = 'conflict';
        this.options.onStatus({ kind: 'conflict' });
        return;
      case 'unauthorized':
        this.paused = 'unauthorized';
        this.options.onStatus({ kind: 'unauthorized' });
        return;
      case 'blocked':
        this.paused = 'blocked';
        this.options.onStatus({ kind: 'blocked', message: outcome.message });
        return;
      case 'confirm':
        this.paused = 'confirm';
        this.options.onStatus({ kind: 'confirm', reason: outcome.reason, removedRatio: outcome.removedRatio });
        return;
      case 'offline':
      case 'error': {
        const delay = RETRY_DELAYS[Math.min(this.retryCount, RETRY_DELAYS.length - 1)] ?? 60000;
        this.retryCount++;
        this.options.onStatus(
          outcome.kind === 'offline' ? { kind: 'offline' } : { kind: 'retrying', message: outcome.message, retryInMs: delay },
        );
        this.clearRetry();
        this.retryTimer = this.setTimer(() => {
          this.retryTimer = null;
          // 「仍要存回」只對使用者確認過的那份內容有效；之後又改過就要重新檢查（S-14）
          void this.flush(confirmed && this.latest === text);
        }, delay);
        return;
      }
    }
  }
}
