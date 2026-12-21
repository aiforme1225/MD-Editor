/**
 * 背景偵測遠端變更（規格書 F-CONF-3）：編輯中每 30 秒檢查一次 Drive 上的版本，
 * 切回這個分頁、網路恢復時立即檢查。分頁在背景時不檢查（省下 API 請求）。
 *
 * 目前只開一篇筆記，所以直接查這個檔案的中繼資料（每次 1 個請求）；
 * Phase 2 有 vault 索引後改用 Drive changes API 一次查整個 vault。
 */

export const POLL_INTERVAL = 30_000;

export interface Version {
  md5Checksum?: string;
  version?: string;
}

/**
 * 比較 Drive 上目前的版本和基準版本（開檔或上次存檔時的版本）：
 * - same：沒變
 * - stale：查到的比基準還舊（例如查詢途中自己剛存檔），忽略
 * - changed：被別的裝置改過
 */
export function compareRemote(base: Version, remote: Version): 'same' | 'stale' | 'changed' {
  // 內容相同（version 也會因為改名、分享等變動而增加，只看內容）
  if (base.md5Checksum && remote.md5Checksum && base.md5Checksum === remote.md5Checksum) return 'same';
  const baseVersion = Number(base.version);
  const remoteVersion = Number(remote.version);
  if (base.version && remote.version && Number.isFinite(baseVersion) && Number.isFinite(remoteVersion)) {
    return remoteVersion > baseVersion ? 'changed' : 'stale';
  }
  return base.md5Checksum && remote.md5Checksum ? 'changed' : 'same';
}

type Timer = ReturnType<typeof setInterval>;

export interface RemoteWatchOptions {
  check: () => Promise<void>;
  isVisible?: () => boolean;
  interval?: number;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

/** 定時呼叫 check()；同時只會有一個檢查在進行 */
export class RemoteWatch {
  private timer: Timer | null = null;
  private running = false;
  private readonly isVisible: () => boolean;

  constructor(private readonly options: RemoteWatchOptions) {
    this.isVisible = options.isVisible ?? (() => document.visibilityState === 'visible');
  }

  start(): void {
    if (this.timer) return;
    const set = this.options.setTimer ?? ((fn, ms) => setInterval(fn, ms));
    this.timer = set(() => {
      if (this.isVisible()) void this.checkNow();
    }, this.options.interval ?? POLL_INTERVAL);
  }

  stop(): void {
    if (!this.timer) return;
    (this.options.clearTimer ?? ((timer) => clearInterval(timer)))(this.timer);
    this.timer = null;
  }

  /** 立即檢查（切回分頁、網路恢復時）；上一次檢查還沒結束就略過 */
  async checkNow(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.options.check();
    } catch {
      // 離線或暫時的錯誤：下次再檢查
    } finally {
      this.running = false;
    }
  }
}
