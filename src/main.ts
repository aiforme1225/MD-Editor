import { mount } from 'svelte';
import App from './ui/App.svelte';
import { INDEX_DB_NAME } from './index/store';
import { OPLOG_DB_NAME } from './sync/oplog';
import { applyFontSizes, applyTheme, isPublicComputer, prefs } from './ui/prefs';
import './ui/theme.css';

// 畫面出現前先套用手動選擇的深淺主題，避免先閃一下另一個主題（F-THEME-2）
applyTheme(prefs.theme);
// 字體大小也一樣先套用（F-THEME-5）
applyFontSizes(prefs.noteFontSize, prefs.uiFontSize);

// 公用電腦模式（N-SEC-8）：刪掉之前留在這台電腦的索引、附件快取與操作記錄（這次只放在記憶體）
if (isPublicComputer()) {
  for (const name of [INDEX_DB_NAME, OPLOG_DB_NAME]) {
    try {
      indexedDB.deleteDatabase(name);
    } catch {
      // 瀏覽器禁止網站資料：本來就沒有存
    }
  }
}

const target = document.getElementById('app');
if (!target) {
  throw new Error('找不到 #app 掛載點');
}

export default mount(App, { target });

/**
 * 註冊 Service Worker（public/sw.js）：快取 App 本體，再開啟時更快、離線也打得開（規格書 5.2）。
 * 只在正式版註冊；開發時（npm run dev）不註冊，避免快取住舊的程式。
 * 「登出並清除本機資料」會取消註冊（sign-out.ts）。
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 註冊失敗（例如瀏覽器禁止）：照常使用，只是沒有離線快取
    });
  });
}
