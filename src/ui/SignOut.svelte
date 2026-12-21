<!--
  「登出並清除本機資料」（規格書 N-SEC-7）：按鈕＋確認對話框。首頁與編輯器的檔名列都有。
  清除前一定先確認，並列出會一起遺失的未上傳草稿；Drive 上的筆記完全不受影響。
  完成後回到首頁（?signedOut=revoked｜local｜unrevoked），首頁顯示結果與「記得也登出 Google 帳號」；
  撤銷授權失敗（登入過期）不擋住清除，改在首頁請使用者到 Google 帳戶移除授權。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { LogOut, TriangleAlert, X } from '@lucide/svelte';
  import { signOutAndClear } from '../auth/sign-out';
  import { type Draft, draftStore } from '../sync/drafts';

  let {
    token,
    iconOnly = false,
    hideTrigger = false,
    unsaved = false,
    fileId = null,
    onleave,
  }: {
    /** 目前的 access token；沒有登入時是 null（無法撤銷授權，改請使用者到 Google 帳戶移除） */
    token: () => string | null;
    /** 編輯器檔名列用的圖示按鈕 */
    iconOnly?: boolean;
    /** 不顯示按鈕（手機版改從標題列的「更多」選單呼叫 openDialog()），只留確認對話框 */
    hideTrigger?: boolean;
    /** 這個頁面還有修改沒存回 Drive */
    unsaved?: boolean;
    /** 這個頁面的筆記；已經有草稿時不重複列出 */
    fileId?: string | null;
    /** 清除完成、即將離開頁面（編輯器用來取消「還有未存的修改」的離開警告） */
    onleave?: () => void;
  } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  let drafts = $state<Draft[]>([]);
  let hasToken = $state(false);
  let busy = $state(false);
  let failed = $state<string[]>([]);
  const unsavedHere = $derived(unsaved && !drafts.some((draft) => draft.fileId === fileId));

  /** 打開確認對話框（按鈕按下時；手機版由「更多」選單呼叫） */
  export async function openDialog() {
    failed = [];
    hasToken = token() !== null;
    drafts = await draftStore.list().catch((): Draft[] => []);
    dialog?.showModal();
  }

  function close() {
    if (!busy) dialog?.close();
  }

  async function confirm() {
    busy = true;
    try {
      const result = await signOutAndClear(token());
      if (result.failed.length > 0) {
        failed = result.failed;
        return;
      }
      onleave?.();
      // 撤銷失敗（登入過期）不擋住登出：本機資料已清除，首頁提醒到 Google 帳戶移除授權
      location.replace(`/?signedOut=${result.revoked ? 'revoked' : result.revokeFailed ? 'unrevoked' : 'local'}`);
    } finally {
      busy = false;
    }
  }
</script>

{#if !hideTrigger}
<button
  type="button"
  class={iconOnly ? 'trigger icon-only' : 'trigger'}
  title={t('登出並清除這台電腦上的 MD-Editor 資料（在別人的電腦上用完時）')}
  aria-label={iconOnly ? t('登出並清除本機資料') : undefined}
  onmousedown={(event) => event.preventDefault()}
  onclick={openDialog}
>
  <LogOut size={16} strokeWidth={1.75} aria-hidden="true" />
  {#if !iconOnly}<span>{t('登出並清除本機資料')}</span>{/if}
</button>
{/if}

<dialog
  bind:this={dialog}
  aria-labelledby="sign-out-title"
  oncancel={(event) => {
    event.preventDefault();
    close();
  }}
>
  <header>
    <h2 id="sign-out-title">{t('登出並清除本機資料')}</h2>
    <button type="button" class="icon-button" aria-label={t('取消')} title={t('取消')} disabled={busy} onclick={close}>
      <X size={18} aria-hidden="true" />
    </button>
  </header>

  <div class="body">
    <p>{t('在別人的電腦上用完時使用。會做這些事：')}</p>
    <ul>
      {#if hasToken}
        <li>{t('撤銷 MD-Editor 存取你的 Google Drive 的授權')}</li>
      {/if}
      <li>{t('清除這個瀏覽器裡的 MD-Editor 資料：未上傳的草稿、介面偏好')}</li>
      <li>{t('關閉其他分頁中開著的筆記')}</li>
    </ul>
    <p class="muted">{t('Drive 上的筆記不會有任何變動。')}</p>

    {#if unsavedHere || drafts.length > 0}
      <div class="warning" role="alert">
        <TriangleAlert size={16} aria-hidden="true" />
        <div>
          <p>{t('以下修改還沒存回 Drive，清除後會遺失：')}</p>
          <ul>
            {#if unsavedHere}<li>{t('這個頁面的筆記')}</li>{/if}
            {#each drafts as draft (draft.fileId)}
              <li>{draft.name || t('（未命名）')}</li>
            {/each}
          </ul>
          <p>{t('如果要保留，先取消，等狀態列顯示「已儲存」，或從首頁開啟草稿存回 Drive。')}</p>
        </div>
      </div>
    {/if}

    <p class="muted">
      {#if hasToken}
        {t('撤銷授權後，Drive 的「開啟工具」選單也不會再出現 MD-Editor，之後要使用時，回到首頁按「用 Google 帳號登入」重新授權。')}
      {:else}
        {t('這個頁面沒有登入，無法撤銷授權；可以到')}
        <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">{t('Google 帳戶的「第三方連結」')}</a>
        {t('移除 MD-Editor 的存取權。')}
      {/if}
      {t('Google 帳號本身不會登出，在別人的電腦上請記得另外登出 Google。')}
    </p>

    {#if failed.length > 0}
      <p class="error" role="alert">
        {t('以下項目沒有清除成功：{0}。請關閉其他 MD-Editor 分頁後再試一次（這個頁面已停止在本機暫存修改）。', failed.join(t('、')))}
      </p>
    {/if}
  </div>

  <footer>
    <button type="button" class="text-button" disabled={busy} onclick={close}>{t('取消')}</button>
    <button type="button" class="text-button danger" disabled={busy} onclick={confirm}>
      {busy ? t('正在清除…') : failed.length > 0 ? t('再試一次') : t('登出並清除')}
    </button>
  </footer>
</dialog>

<style>
  .trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .trigger.icon-only {
    padding: 4px 6px;
  }

  .trigger:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  dialog {
    width: min(30rem, calc(100vw - 32px));
    padding: 0;
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-primary);
    color: var(--text-normal);
    box-shadow: var(--shadow-overlay);
    text-align: left;
  }

  dialog::backdrop {
    background: var(--scrim);
  }

  header,
  footer {
    display: flex;
    align-items: center;
    padding: 14px 20px;
  }

  header {
    justify-content: space-between;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  footer {
    justify-content: flex-end;
    gap: 8px;
    border-top: 1px solid var(--background-modifier-border);
    background: var(--background-secondary);
  }

  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  .body {
    display: grid;
    gap: 10px;
    padding: 14px 20px 18px;
    font-size: 0.875rem;
  }

  p,
  ul {
    margin: 0;
  }

  ul {
    padding-left: 1.25rem;
  }

  .muted {
    color: var(--text-muted);
  }

  a {
    color: var(--text-accent);
  }

  .warning {
    display: flex;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--status-warning);
    border-radius: 6px;
  }

  .warning > :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--status-warning);
  }

  .warning > div {
    display: grid;
    gap: 6px;
  }

  .error {
    color: var(--status-danger);
  }

  .text-button {
    padding: 5px 14px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .text-button:hover:not(:disabled) {
    border-color: var(--text-muted);
  }

  .text-button.danger {
    border-color: var(--status-danger);
    color: var(--status-danger);
    font-weight: 600;
  }

  .text-button:disabled,
  .icon-button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .icon-button {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .icon-button:hover:not(:disabled) {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .trigger:focus-visible,
  .text-button:focus-visible,
  .icon-button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  /* 手機：對話框占滿整個畫面（避開瀏海與底部手勢列），內容自己捲動；網址列伸縮時高度用 dvh 才不會被切掉 */
  @media (max-width: 600px) {
    dialog {
      width: 100%;
      max-width: none;
      height: 100dvh;
      max-height: none;
      margin: 0;
      padding-top: env(safe-area-inset-top);
      padding-bottom: env(safe-area-inset-bottom);
      border: 0;
      border-radius: 0;
    }
  }
</style>
