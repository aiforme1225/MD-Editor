/**
 * 多個瀏覽器分頁的協調（規格書 6.8）：同一篇筆記在兩個分頁同時開啟時，後開的分頁先以唯讀顯示，
 * 使用者可以選「改在這裡編輯」，原本的分頁就改成唯讀。避免兩個分頁輪流存檔、互相覆蓋。
 *
 * 用 BroadcastChannel 在同一個瀏覽器的分頁之間傳訊息；不支援的瀏覽器就不協調（衝突偵測仍會保護）。
 *
 * 兩個分頁幾乎同時開同一篇（彼此都還在等回答）時，以「先開始詢問的」為準：先開的回答「我正在編輯」，
 * 後開的不回答，結果只有後開的那個唯讀（不會兩邊都能編輯，也不會兩邊都唯讀）。
 */

const CHANNEL = 'md-editor:tabs';
export const ANSWER_TIMEOUT = 300;

type Message =
  /** 開檔時詢問：有沒有分頁正在編輯這篇？at：開始詢問的時間（同時開檔時比先後） */
  | { type: 'hello'; fileId: string; from: string; at?: number }
  /** 回答：我正在編輯 */
  | { type: 'editing'; fileId: string; from: string; to: string }
  /** 我要改在這裡編輯，其他分頁請改成唯讀 */
  | { type: 'take'; fileId: string; from: string };

export interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  close(): void;
}

export interface TabCoordinatorOptions {
  /** 別的分頁改在那邊編輯了：這個分頁要改成唯讀 */
  onTakenOver: () => void;
  channel?: ChannelLike | null;
  tabId?: string;
  timeout?: number;
  /** 目前時間（測試用） */
  now?: () => number;
}

function openChannel(): ChannelLike | null {
  try {
    return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
  } catch {
    return null;
  }
}

export class TabCoordinator {
  private readonly channel: ChannelLike | null;
  private readonly tabId: string;
  private editing = false;
  private waiting: (() => void) | null = null;
  /** 這個分頁開始詢問的時間；還在等回答時，用來和同時詢問的分頁比先後 */
  private askedAt: number | null = null;
  private asking = false;

  constructor(
    private readonly fileId: string,
    private readonly options: TabCoordinatorOptions,
  ) {
    this.channel = options.channel === undefined ? openChannel() : options.channel;
    this.tabId = options.tabId ?? crypto.randomUUID();
    this.channel?.addEventListener('message', (event) => this.receive(event.data as Message));
  }

  /** 開檔時詢問其他分頁；有分頁正在編輯這篇時回傳 true */
  ask(): Promise<boolean> {
    const channel = this.channel;
    if (!channel) return Promise.resolve(false);
    const at = (this.options.now ?? Date.now)();
    this.askedAt = at;
    this.asking = true;
    return new Promise((resolve) => {
      const done = (answer: boolean) => {
        this.waiting = null;
        this.asking = false;
        resolve(answer);
      };
      const timer = setTimeout(() => done(false), this.options.timeout ?? ANSWER_TIMEOUT);
      this.waiting = () => {
        clearTimeout(timer);
        done(true);
      };
      channel.postMessage({ type: 'hello', fileId: this.fileId, from: this.tabId, at } satisfies Message);
    });
  }

  /** 這個分頁是否正在編輯（可以寫入）這篇筆記 */
  setEditing(editing: boolean): void {
    this.editing = editing;
  }

  /** 改在這個分頁編輯：通知其他分頁改成唯讀 */
  takeOver(): void {
    this.editing = true;
    this.channel?.postMessage({ type: 'take', fileId: this.fileId, from: this.tabId } satisfies Message);
  }

  dispose(): void {
    this.channel?.close();
  }

  private startedBefore(message: { from: string; at?: number }): boolean {
    if (this.askedAt === null || typeof message.at !== 'number') return false;
    return this.askedAt < message.at || (this.askedAt === message.at && this.tabId < message.from);
  }

  private receive(message: Message): void {
    if (!message || message.fileId !== this.fileId || message.from === this.tabId) return;
    switch (message.type) {
      case 'hello':
        // 自己也還在等回答：只有比對方先開始詢問才回答（同時間時比分頁代號），避免兩邊都回答而都變唯讀
        if (this.editing && (!this.asking || this.startedBefore(message))) {
          this.channel?.postMessage({
            type: 'editing',
            fileId: this.fileId,
            from: this.tabId,
            to: message.from,
          } satisfies Message);
        }
        return;
      case 'editing':
        if (message.to === this.tabId) this.waiting?.();
        return;
      case 'take':
        if (this.editing) {
          this.editing = false;
          this.options.onTakenOver();
        }
        return;
    }
  }
}
