/**
 * 登出並清除本機資料（規格書 N-SEC-7，在別人的電腦上使用時）：
 * 撤銷 Google 授權，清除這個網站在瀏覽器裡的所有資料（IndexedDB 的草稿與 vault 索引、介面偏好、Service Worker 與快取），
 * 並通知同一個瀏覽器的其他分頁關閉筆記。只動瀏覽器裡的資料，不會碰 Drive 上的任何檔案（鐵則 S-23）。
 *
 * 注意：未上傳的草稿也會被清除；呼叫前要先讓使用者確認。
 */
import { t } from '../i18n';
import { revokeAccess } from './google';
import { INDEX_DB_NAME, indexStore, noteCache } from '../index/store';
import { OPLOG_DB_NAME, opLog } from '../sync/oplog';
import { DB_NAME, draftStore } from '../sync/drafts';

const CHANNEL = 'md-editor:session';
const SIGNED_OUT = 'signed-out';
/** 其他分頁收到通知、關閉資料庫連線的等待上限；超過就當作刪除失敗 */
export const DELETE_TIMEOUT = 5000;

export interface SignOutDeps {
  revoke: (token: string) => Promise<void>;
  /** 停用草稿與 vault 索引的寫入並關閉連線 */
  stopDrafts: () => Promise<void>;
  notifyOtherTabs: () => void;
  indexedDB: IDBFactory | undefined;
  localStorage: Storage | undefined;
  sessionStorage: Storage | undefined;
  caches: CacheStorage | undefined;
  serviceWorker: ServiceWorkerContainer | undefined;
  timeout: number;
}

export interface SignOutResult {
  /** 有 token 而且撤銷成功；沒有 token 時是 false，要請使用者自己到 Google 帳戶移除 */
  revoked: boolean;
  /**
   * 有 token 但撤銷失敗（最常見的是用超過一小時、登入已過期，Google 不接受過期的 token）。
   * 不算清除失敗：本機資料照樣清除、照樣離開頁面，只是要請使用者自己到 Google 帳戶移除授權（重試也不會成功）
   */
  revokeFailed: boolean;
  /** 本機沒有清除成功的項目（顯示給使用者，關閉其他分頁後可以重試） */
  failed: string[];
}

function safely<T>(get: () => T): T | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}

/** 停用草稿與 vault 索引的資料庫（不再讀寫、關閉連線），才能刪除資料庫 */
function stopLocalData(): Promise<void> {
  // 筆記快取的記憶體部分也清掉（IndexedDB 的部分在索引資料庫裡，會整個刪除）
  noteCache.clear();
  return Promise.all([draftStore.shutdown(), indexStore.shutdown(), opLog.shutdown()]).then(() => undefined);
}

function browserDeps(): SignOutDeps {
  return {
    revoke: revokeAccess,
    stopDrafts: stopLocalData,
    notifyOtherTabs: () => {
      if (typeof BroadcastChannel === 'undefined') return;
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage({ type: SIGNED_OUT });
      channel.close();
    },
    indexedDB: safely(() => globalThis.indexedDB),
    localStorage: safely(() => globalThis.localStorage),
    sessionStorage: safely(() => globalThis.sessionStorage),
    caches: safely(() => globalThis.caches),
    serviceWorker: safely(() => globalThis.navigator?.serviceWorker),
    timeout: DELETE_TIMEOUT,
  };
}

function deleteDatabase(factory: IDBFactory, name: string, timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    // blocked：還有分頁開著連線；收到通知後會關閉，等一下就會成功
    const timer = setTimeout(() => reject(new Error(t('還有其他分頁正在使用'))), timeout);
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve();
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error ?? new Error(t('刪除失敗')));
    };
  });
}

/** 撤銷授權並清除這台電腦上的所有 MD-Editor 資料。每一項都會嘗試，失敗的列在 failed */
export async function signOutAndClear(token: string | null, deps: Partial<SignOutDeps> = {}): Promise<SignOutResult> {
  const d = { ...browserDeps(), ...deps };
  const failed: string[] = [];
  const attempt = async (label: string, task: () => Promise<void> | void) => {
    try {
      await task();
    } catch {
      failed.push(label);
    }
  };

  // 先停用草稿並通知其他分頁，資料庫連線都關閉後才刪得掉
  await attempt(t('本機草稿'), d.stopDrafts);
  await attempt(t('通知其他分頁'), d.notifyOtherTabs);

  let revoked = false;
  let revokeFailed = false;
  if (token) {
    try {
      await d.revoke(token);
      revoked = true;
    } catch {
      revokeFailed = true;
    }
  }

  const idb = d.indexedDB;
  if (idb) {
    await attempt(t('本機草稿'), async () => {
      const names = typeof idb.databases === 'function' ? (await idb.databases()).map((db) => db.name) : [];
      // 不支援列出資料庫的瀏覽器（例如較舊的 Firefox）：至少刪除已知的三個（草稿、vault 索引、操作記錄）
      const all = new Set([DB_NAME, INDEX_DB_NAME, OPLOG_DB_NAME, ...names.filter((name): name is string => !!name)]);
      await Promise.all([...all].map((name) => deleteDatabase(idb, name, d.timeout)));
    });
  }
  // 這個網站的 localStorage／sessionStorage 只有 MD-Editor 在用，整個清掉
  await attempt(t('介面偏好'), () => d.localStorage?.clear());
  await attempt(t('介面偏好'), () => d.sessionStorage?.clear());
  const caches = d.caches;
  if (caches) await attempt(t('離線快取'), async () => void (await Promise.all((await caches.keys()).map((key) => caches.delete(key)))));
  const sw = d.serviceWorker;
  if (sw) await attempt(t('離線快取'), async () => void (await Promise.all((await sw.getRegistrations()).map((r) => r.unregister()))));

  return { revoked, revokeFailed, failed: [...new Set(failed)] };
}

/** 其他分頁登出並清除了本機資料時呼叫 onSignedOut；回傳取消訂閱的函式 */
export function onSignedOutElsewhere(onSignedOut: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener('message', (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (typeof data === 'object' && data !== null && (data as { type?: unknown }).type === SIGNED_OUT) {
      // 先停用草稿、關閉連線，讓登出的分頁能刪除資料庫
      void stopLocalData().finally(onSignedOut);
    }
  });
  return () => channel.close();
}
