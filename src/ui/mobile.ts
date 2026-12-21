/**
 * 手機（窄螢幕、觸控）版面的共用工具（規格書 F-UI-5）：
 * - trackVisualViewport()：追蹤「實際看得到的畫面」（扣掉螢幕鍵盤），讓工具列貼在鍵盤上方
 * - swipeCloses()：判斷在抽屜上的滑動是不是「往外滑、收起抽屜」
 * - isTouchDevice()：主要的指標是手指（沒有滑鼠、沒有實體鍵盤的機率高）
 *
 * 只動畫面，不碰 Drive、不寫 Vault。
 */

/** 抽屜收起的最小水平滑動距離（px）：太小會和捲動、點擊混在一起 */
export const SWIPE_CLOSE_DISTANCE = 60;

/**
 * 在抽屜上滑動了 (dx, dy) 之後，要不要收起抽屜。
 * 左側抽屜往左滑、右側抽屜往右滑才算；而且要以水平為主（水平距離大於垂直距離的 1.5 倍），
 * 上下捲動檔案樹時手指稍微偏一點不會誤收。
 */
export function swipeCloses(dx: number, dy: number, side: 'left' | 'right'): boolean {
  const outward = side === 'left' ? -dx : dx;
  return outward >= SWIPE_CLOSE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** 主要的指標是手指（手機、平板）。用來隱藏只對鍵盤有用的東西，例如快捷鍵一覽 */
export function isTouchDevice(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * 把「實際看得到的畫面」的高度與位置寫成 CSS 變數 --viewport-height、--viewport-top（放在 <html> 上）。
 *
 * 為什麼需要：iPhone 的 Safari 彈出鍵盤時，版面的高度不會變（鍵盤是蓋上去的），
 * 只有 visualViewport 會變小、還可能往下捲；不處理的話，放在畫面底部的格式工具列會被鍵盤擋住。
 * Android 的 Chrome 有 viewport 的 interactive-widget=resizes-content（index.html）會自己縮小版面，
 * 這裡算出來的值和版面高度相同，不會互相衝突。
 *
 * onchange：畫面大小改變時呼叫（例如鍵盤彈出），編輯器用來把游標捲回看得到的地方。
 * 回傳停止追蹤的函式。
 */
export function trackVisualViewport(onchange?: () => void): () => void {
  const viewport = typeof window === 'undefined' ? undefined : window.visualViewport;
  if (!viewport) return () => {};
  const root = document.documentElement;
  let frame = 0;

  const update = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      root.style.setProperty('--viewport-height', `${Math.round(viewport.height)}px`);
      root.style.setProperty('--viewport-top', `${Math.round(viewport.offsetTop)}px`);
      onchange?.();
    });
  };

  update();
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  return () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
    root.style.removeProperty('--viewport-height');
    root.style.removeProperty('--viewport-top');
  };
}
