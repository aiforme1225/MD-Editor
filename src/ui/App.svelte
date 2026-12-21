<!--
  路由（網址格式見 routes.ts）：
  - /open?state=...：從 Drive「開啟工具」進來。沒有登入就自動轉址到 Google 靜默登入（使用者不用按）
  - /v/<vaultId>/f/<fileId>、/f/<fileId>：重新整理、書籤、Ctrl＋點擊連結開的新分頁（F-OPEN-7、F-LINK-2）
  - /v/<vaultId>/new?name=…：點擊未建立的筆記連結（F-LINK-3），一樣先登入
  - /v/<vaultId>：從首頁開啟 vault（F-OPEN-10），只顯示檔案樹與歡迎畫面，一樣先登入
  - /auth/callback：Google 轉址回來，取得憑證後立刻清掉網址中的憑證，回到原本的 /open
  - 其他：首頁（Home.svelte，F-OPEN-10）。登入過一次之後打開首頁就自動靜默登入（規格書 7.1），
    登入後可以選擇 vault 或筆記；還沒上傳的本機草稿（F-OFF-4）、「登出並清除本機資料」（N-SEC-7）
  - /help：使用說明（Help.svelte，需要時才載入），不用登入、不轉址
  - /?signedOut=revoked｜local｜unrevoked：登出並清除本機資料後回到首頁，顯示結果（unrevoked＝撤銷授權失敗）
  在檔案樹或快速切換開啟同一個 vault 的另一篇筆記時，不重新載入頁面（navigate）：
  登入憑證只放在記憶體（N-SEC-3），重新載入就要再轉址登入一次。換網址、換掉編輯器，瀏覽器的上一頁也能回去。
  編輯器主畫面（分頁列、編輯區、安全狀態列）的設計見 DESIGN.md 與
  .impeccable/surfaces/index-html.md，Phase 1 再實作。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { onMount } from 'svelte';
  import { beginRedirectSignIn, CALLBACK_PATH, completeRedirectSignIn, type Session } from '../auth/google';
  import { onSignedOutElsewhere } from '../auth/sign-out';
  import { parseRoute, type VaultHint } from './routes';
  import { prefs } from './prefs';
  import Home from './Home.svelte';
  import NoteEditor from './NoteEditor.svelte';
  import NewFromDrive from './NewFromDrive.svelte';

  const callback = location.pathname === CALLBACK_PATH ? completeRedirectSignIn(location.hash) : null;
  // 立刻把含有憑證的網址從網址列與瀏覽紀錄中換掉
  if (callback) history.replaceState(null, '', callback.returnTo);
  /** 登入憑證：編輯器中重新登入時會換成新的，切換筆記時沿用 */
  let session = $state.raw<Session | null>(callback?.ok ? callback.session : null);
  const authProblem = callback && !callback.ok ? { error: callback.error, needsInteraction: callback.needsInteraction } : null;

  const initialRoute = parseRoute(location.pathname, location.search);
  let route = $state.raw(initialRoute);
  /** 站內切換筆記時帶過去的 vault 資訊（省下往上找 vault 的請求） */
  let vaultHint = $state.raw<VaultHint | null>(null);
  /** 每次切換都換一個新的編輯器（不沿用上一篇的狀態） */
  let generation = $state(0);
  const signedOut = initialRoute.kind === 'home' ? new URLSearchParams(location.search).get('signedOut') : null;
  if (signedOut) history.replaceState(null, '', '/');
  /** 另一個分頁登出並清除了本機資料：關閉這個分頁的筆記，憑證也跟著丟掉 */
  let signedOutElsewhere = $state(false);
  const openState = $derived(
    route.kind === 'note' || route.kind === 'new' || route.kind === 'drive-new' || route.kind === 'vault' ? route.state : null,
  );

  function isVaultHint(value: unknown): value is VaultHint {
    const hint = value as Partial<VaultHint> | null;
    return typeof hint?.vaultId === 'string' && typeof hint.vaultName === 'string' && typeof hint.filePath === 'string';
  }

  /** 站內切換到另一篇筆記（不重新載入頁面） */
  function navigate(url: string, hint: VaultHint | null = null) {
    // vault 資訊也記在瀏覽紀錄裡：按上一頁／下一頁回來時一樣不用再往上找 vault
    history.pushState(hint, '', url);
    route = parseRoute(location.pathname, location.search);
    vaultHint = hint;
    generation++;
  }

  function redirectSignIn(silent: boolean) {
    if (!openState) return;
    beginRedirectSignIn({ returnTo: location.pathname + location.search, loginHint: openState.userId, silent });
  }

  onMount(() => {
    // 從 Drive 開檔且還沒登入、也還沒試過：靜默轉址登入
    if (openState && !session && !authProblem) redirectSignIn(true);
    // 首頁：登入過一次（記得帳號）就自動靜默登入；剛登出、或這次靜默登入已經失敗過就不再轉址（避免一直轉）
    else if (route.kind === 'home' && !session && !authProblem && !signedOut) {
      const account = prefs.homeAccount;
      if (account) beginRedirectSignIn({ returnTo: '/', loginHint: account.email, silent: true });
    }
    // 瀏覽器的上一頁／下一頁：換回那個網址的筆記
    const onPop = (event: PopStateEvent) => {
      route = parseRoute(location.pathname, location.search);
      vaultHint = isVaultHint(event.state) ? event.state : null;
      generation++;
    };
    window.addEventListener('popstate', onPop);
    const stop = onSignedOutElsewhere(() => (signedOutElsewhere = true));
    return () => {
      window.removeEventListener('popstate', onPop);
      stop();
    };
  });

</script>

{#if signedOutElsewhere}
  <main>
    <h1>MD-Editor</h1>
    <p class="result" role="status">{t('已在另一個分頁登出並清除這台電腦上的 MD-Editor 資料，這個分頁的筆記已關閉。')}</p>
    <a class="button" href="/">{t('回到首頁')}</a>
  </main>
{:else if route.kind === 'help'}
  <!-- 使用說明：說明書（每種語言一份）打包在另外的檔案，只有打開這頁才下載 -->
  {#await Promise.all([import('./Help.svelte'), import('./help-manual').then((module) => module.loadManual())]) then [{ default: Help }, manual]}
    <Help {navigate} {manual} />
  {:catch}
    <main>
      <p class="result" role="alert">{t('使用說明載入失敗，請檢查網路後重新整理。')}</p>
      <a class="button" href="/">{t('回到首頁')}</a>
    </main>
  {/await}
{:else if openState && session && route.kind === 'drive-new'}
  <!-- Drive「新增」選單（F-OPEN-8）：先問新筆記的名稱 -->
  <NewFromDrive folderId={route.folderId} userId={openState.userId} {session} {navigate} />
{:else if openState && session}
  {#key generation}
    <NoteEditor
      state={openState}
      {session}
      jump={route.kind === 'note' ? route.jump : null}
      create={route.kind === 'new' ? route.note : null}
      browse={route.kind === 'vault' ? route.vaultId : null}
      {vaultHint}
      {navigate}
      onsession={(next) => (session = next)}
    />
  {/key}
{:else if openState}
  <main>
    <h1>MD-Editor</h1>
    {#if authProblem}
      {#if authProblem.needsInteraction}
        <p>{t('第一次使用，或 Google 帳號已登出時，需要登入並授權存取 Google Drive。')}</p>
      {:else}
        <p class="result" role="alert">{t('登入失敗：{0}。', authProblem.error)}</p>
      {/if}
      <button type="button" onclick={() => redirectSignIn(false)}>{t('用 Google 帳號登入')}</button>
    {:else}
      <p>{t('正在登入 Google…')}</p>
    {/if}
  </main>
{:else}
  <!-- 首頁（F-OPEN-10）：登入後換掉 key，重新讀取帳號 -->
  {#key session}
    <Home
      {session}
      {authProblem}
      {signedOut}
      invalidReason={route.kind === 'invalid' ? route.reason : null}
      {navigate}
    />
  {/key}
{/if}

<style>
  main {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 0.75rem;
    height: 100%;
    padding: 1.5rem;
    text-align: center;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 600;
  }

  p {
    max-width: 36rem;
    margin: 0;
    color: var(--text-muted);
  }

  .result {
    color: var(--text-normal);
  }

  button,
  .button {
    padding: 0.5rem 1rem;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-secondary);
    color: var(--text-normal);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }

  button:hover:not(:disabled),
  .button:hover {
    border-color: var(--text-muted);
  }

  button:focus-visible,
  .button:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }
</style>
