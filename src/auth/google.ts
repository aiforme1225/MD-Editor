/**
 * Google 登入（規格書 7.1）。兩種方式，access token 都只放在記憶體，
 * 不寫入 localStorage、sessionStorage 或 IndexedDB（N-SEC-3）：
 *
 * - 轉址登入（`beginRedirectSignIn`／`completeRedirectSignIn`）：從 Drive 開檔時使用。
 *   以 `prompt=none` 靜默完成，使用者不用按任何東西；不需要使用者點擊觸發。
 * - 彈出視窗登入（`signIn`，GIS token model）：首頁「連結到 Google Drive」與編輯中登入過期時使用，
 *   不會離開頁面，未存的修改不會遺失。必須由使用者點擊觸發。
 */

import { t } from '../i18n';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  // 讓 App 出現在 Drive 的「開啟工具」選單（Phase 0 驗證 R1 用）
  'https://www.googleapis.com/auth/drive.install',
] as const;

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const CALLBACK_PATH = '/auth/callback';
/** 轉址登入的防偽造亂數；只存這個亂數，不存任何憑證 */
const NONCE_KEY = 'md-editor:oauth-nonce';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string; login_hint?: string }): void;
}

interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    login_hint?: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type: string; message?: string }) => void;
  }): TokenClient;
  hasGrantedAllScopes(response: TokenResponse, ...scopes: string[]): boolean;
  revoke(token: string, done?: (response: { successful: boolean; error?: string; error_description?: string }) => void): void;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

let gisLoading: Promise<GoogleOAuth2> | null = null;

/** 載入 Google 登入元件（GIS）。載入失敗（例如網路剛好斷掉）時不記住失敗，下次呼叫會重新載入 */
export function loadGis(): Promise<GoogleOAuth2> {
  gisLoading ??= new Promise((resolve, reject) => {
    const ready = () => {
      const oauth2 = window.google?.accounts?.oauth2;
      if (oauth2) resolve(oauth2);
      else reject(new Error(t('Google 登入元件載入後找不到 oauth2')));
    };
    if (window.google?.accounts?.oauth2) return ready();
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.onload = ready;
    script.onerror = () => {
      // 拿掉失敗的 <script>，下次重新插入一個新的
      script.remove();
      reject(new Error(t('無法載入 Google 登入元件')));
    };
    document.head.append(script);
  });
  const loading = gisLoading;
  // 失敗的 Promise 不留著，否則之後每次登入、撤銷授權都會立刻失敗，只能重新整理頁面
  loading.catch(() => {
    if (gisLoading === loading) gisLoading = null;
  });
  return loading;
}

export interface Session {
  token: string;
  expiresAt: number;
}

/**
 * 跳出 Google 登入與授權視窗。必須由使用者點擊觸發，否則瀏覽器會擋下彈出視窗。
 * @param loginHint Drive 傳來的 userId，避免多帳號時選錯（F-OPEN-3）
 */
export async function signIn(loginHint: string | null): Promise<Session> {
  const id = clientId();
  const oauth2 = await loadGis();

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: id,
      scope: SCOPES.join(' '),
      ...(loginHint ? { login_hint: loginHint } : {}),
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description ?? response.error ?? t('登入失敗')));
          return;
        }
        if (!oauth2.hasGrantedAllScopes(response, SCOPES[0])) {
          reject(new Error(t('沒有授予存取 Google Drive 的權限，無法開啟筆記')));
          return;
        }
        resolve({ token: response.access_token, expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000 });
      },
      error_callback: (error) => reject(new Error(error.message ?? t('登入視窗錯誤：{0}', error.type))),
    });
    client.requestAccessToken();
  });
}

/**
 * 撤銷授權（N-SEC-7）：這個 token 以及 App 取得的所有權限都會失效，
 * 之後要再用 App（包括「開啟工具」選單）都要重新授權。
 */
export async function revokeAccess(token: string): Promise<void> {
  const oauth2 = await loadGis();
  await new Promise<void>((resolve, reject) => {
    oauth2.revoke(token, (response) => {
      if (response.successful) resolve();
      else reject(new Error(response.error_description ?? response.error ?? t('撤銷授權失敗')));
    });
  });
}

function clientId(): string {
  const id = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  if (!id) throw new Error(t('沒有設定 VITE_GOOGLE_CLIENT_ID'));
  return id;
}

/**
 * 轉址到 Google 登入，完成後回到 `${origin}/auth/callback`，再由 completeRedirectSignIn 處理。
 * @param returnTo 登入後要回到的站內路徑（例如 `/open?state=...`）
 * @param silent true 時使用 prompt=none：已登入且授權過就直接回來，不顯示任何畫面
 */
export function beginRedirectSignIn(options: { returnTo: string; loginHint: string | null; silent: boolean }): void {
  const nonce = crypto.randomUUID();
  sessionStorage.setItem(NONCE_KEY, nonce);
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: `${location.origin}${CALLBACK_PATH}`,
    response_type: 'token',
    scope: SCOPES.join(' '),
    include_granted_scopes: 'true',
    state: JSON.stringify({ n: nonce, r: options.returnTo, s: options.silent }),
  });
  if (options.loginHint) params.set('login_hint', options.loginHint);
  if (options.silent) params.set('prompt', 'none');
  location.assign(`${AUTH_URL}?${params}`);
}

export type RedirectResult =
  | { ok: true; session: Session; returnTo: string }
  | {
      ok: false;
      error: string;
      /** 需要使用者互動（第一次授權、Google 帳號已登出），改顯示登入按鈕 */
      needsInteraction: boolean;
      returnTo: string;
    };

/**
 * 是不是站內路徑（避免被利用成開放轉址）：要以單一個 `/` 開頭；不接受 `//`、反斜線（瀏覽器把 `/\evil.com` 當成 `//evil.com`）
 * 與控制字元（瀏覽器解析網址時會先刪掉 tab、換行，`/<tab>/evil.com` 也會變成 `//evil.com`）。2026-11-02 安全性審查
 */
export function isSamePath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !/[\\\u0000-\u001f\u007f]/.test(path);
}

/** 處理 Google 轉址回來時網址 # 後面的參數。呼叫端要立刻用 history.replaceState 清掉網址中的憑證。 */
export function completeRedirectSignIn(hash: string): RedirectResult {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const expectedNonce = sessionStorage.getItem(NONCE_KEY);
  sessionStorage.removeItem(NONCE_KEY);

  let returnTo = '/';
  let nonce: unknown;
  try {
    const state: unknown = JSON.parse(params.get('state') ?? '');
    if (typeof state === 'object' && state !== null) {
      const r = (state as Record<string, unknown>).r;
      nonce = (state as Record<string, unknown>).n;
      if (typeof r === 'string' && isSamePath(r)) returnTo = r;
    }
  } catch {
    // state 不是 JSON：當作驗證失敗
  }

  if (!expectedNonce || nonce !== expectedNonce) {
    return { ok: false, error: t('登入回應驗證失敗'), needsInteraction: true, returnTo };
  }

  const error = params.get('error');
  if (error) {
    const needsInteraction = ['interaction_required', 'login_required', 'consent_required', 'account_selection_required'].includes(error);
    return { ok: false, error, needsInteraction, returnTo };
  }

  const token = params.get('access_token');
  const granted = (params.get('scope') ?? '').split(' ');
  if (!token) return { ok: false, error: t('登入回應沒有存取權杖'), needsInteraction: true, returnTo };
  if (!granted.includes(SCOPES[0])) {
    return { ok: false, error: t('沒有授予存取 Google Drive 的權限，無法開啟筆記'), needsInteraction: true, returnTo };
  }
  const expiresIn = Number(params.get('expires_in') ?? '3600');
  return { ok: true, session: { token, expiresAt: Date.now() + expiresIn * 1000 }, returnTo };
}
