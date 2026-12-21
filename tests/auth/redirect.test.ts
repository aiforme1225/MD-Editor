import { beforeEach, describe, expect, it } from 'vitest';
import { completeRedirectSignIn, SCOPES } from '../../src/auth/google';

const NONCE_KEY = 'md-editor:oauth-nonce';
const store = new Map<string, string>();

// Node 沒有 sessionStorage，用最小的替身
globalThis.sessionStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
} as Storage;

function hash(params: Record<string, string>) {
  return `#${new URLSearchParams(params)}`;
}

const state = (nonce: string, returnTo = '/open?state=x') => JSON.stringify({ n: nonce, r: returnTo, s: true });

describe('completeRedirectSignIn', () => {
  beforeEach(() => {
    store.clear();
    store.set(NONCE_KEY, 'nonce-1');
  });

  it('成功：取得憑證並回到原本的頁面', () => {
    const result = completeRedirectSignIn(
      hash({ access_token: 'tok', expires_in: '3599', scope: SCOPES.join(' '), state: state('nonce-1') }),
    );
    expect(result).toMatchObject({ ok: true, session: { token: 'tok' }, returnTo: '/open?state=x' });
  });

  it('用過的亂數會被清掉，不能重複使用', () => {
    completeRedirectSignIn(hash({ access_token: 'tok', scope: SCOPES.join(' '), state: state('nonce-1') }));
    expect(store.has(NONCE_KEY)).toBe(false);
  });

  it('亂數不符（可能是偽造的回應）：不接受憑證', () => {
    const result = completeRedirectSignIn(
      hash({ access_token: 'tok', scope: SCOPES.join(' '), state: state('forged') }),
    );
    expect(result).toMatchObject({ ok: false, needsInteraction: true });
  });

  it('沒有事先記錄亂數：不接受憑證', () => {
    store.clear();
    const result = completeRedirectSignIn(
      hash({ access_token: 'tok', scope: SCOPES.join(' '), state: state('nonce-1') }),
    );
    expect(result.ok).toBe(false);
  });

  // 反斜線、tab、換行：瀏覽器解析時會變成 //evil.example（2026-11-02 安全性審查）
  it.each(['https://evil.example/', '//evil.example/path', 'javascript:alert(1)', '/\\evil.example/', '/\t/evil.example/', '/\n/evil.example/'])(
    '回到站外網址 %s 會被擋下，改回首頁',
    (returnTo) => {
      const result = completeRedirectSignIn(
        hash({ access_token: 'tok', scope: SCOPES.join(' '), state: state('nonce-1', returnTo) }),
      );
      expect(result.returnTo).toBe('/');
    },
  );

  it.each(['interaction_required', 'login_required', 'consent_required'])('%s：需要使用者按登入', (error) => {
    const result = completeRedirectSignIn(hash({ error, state: state('nonce-1') }));
    expect(result).toMatchObject({ ok: false, needsInteraction: true, returnTo: '/open?state=x' });
  });

  it('其他錯誤：顯示錯誤訊息', () => {
    const result = completeRedirectSignIn(hash({ error: 'access_denied', state: state('nonce-1') }));
    expect(result).toMatchObject({ ok: false, error: 'access_denied', needsInteraction: false });
  });

  it('沒有授予 Drive 權限：不接受', () => {
    const result = completeRedirectSignIn(
      hash({ access_token: 'tok', scope: 'https://www.googleapis.com/auth/drive.install', state: state('nonce-1') }),
    );
    expect(result).toMatchObject({ ok: false, needsInteraction: true });
  });
});
