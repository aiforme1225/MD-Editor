/**
 * 安全標頭（規格書 N-SEC-4、N-SEC-9）：檢查 public/_headers 的設定沒有被改掉。
 * Cloudflare Pages 直接讀這個檔案，部署後的回應標頭就是這裡寫的內容。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const headers = readFileSync(join(import.meta.dirname, '../../public/_headers'), 'utf8');
/** 所有網址共用的 CSP（`/*` 區塊） */
const csp = /Content-Security-Policy:\s*(.+)/.exec(headers)?.[1] ?? '';
const directive = (name: string) => csp.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? '';

describe('安全標頭（N-SEC-4、N-SEC-9）', () => {
  it('禁止 inline script，只允許自己的網站與 Google 登入元件', () => {
    expect(directive('script-src')).toBe("script-src 'self' https://accounts.google.com https://apis.google.com");
    expect(directive('default-src')).toBe("default-src 'self'");
  });

  it('不能被別的網頁內嵌（防點擊劫持；2026-11-02 安全性審查）', () => {
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(headers).toMatch(/X-Frame-Options:\s*DENY/);
  });

  it('不能載入外掛、改掉載入位置或用表單把資料送出去（2026-11-02 安全性審查）', () => {
    expect(directive('object-src')).toBe("object-src 'none'");
    expect(directive('base-uri')).toBe("base-uri 'none'");
    expect(directive('form-action')).toBe("form-action 'none'");
  });

  it('其他安全標頭', () => {
    expect(headers).toMatch(/X-Content-Type-Options:\s*nosniff/);
    expect(headers).toMatch(/Referrer-Policy:\s*strict-origin-when-cross-origin/);
    expect(headers).toMatch(/Permissions-Policy:\s*camera=\(\), microphone=\(\), geolocation=\(\)/);
  });
});
