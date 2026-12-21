<!--
  首頁（規格書 F-OPEN-10、7.1）：直接打開 App 網址時顯示。
  - 還沒登入：說明＋「用 Google 帳號登入」（轉址登入，回到首頁）。登入過一次之後，App.svelte 會自動靜默登入
  - 已登入：最近用過的 vault、「開啟 vault…」「開啟筆記…」（選擇視窗見 DrivePicker.svelte，全程唯讀）
  - 都有：還沒上傳的本機草稿（F-OFF-4）、公用電腦模式（N-SEC-8）、登出並清除本機資料（N-SEC-7）
  開 vault 時一律顯示檔案樹＋空白歡迎畫面（/v/<vaultId>，2026-10-23 使用者決定），不自動打開上次的筆記。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { BookOpen, FileText, LogIn, ShieldCheck, Vault } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { beginRedirectSignIn, type Session } from '../auth/google';
  import { DriveClient } from '../drive/client';
  import { createDriveBrowser, type FolderCrumb, type PickerEntry } from '../drive/picker';
  import { isPublicComputer, prefs, setPublicComputer } from './prefs';
  import { noteUrl, type VaultHint, vaultUrl } from './routes';
  import DrivePicker from './DrivePicker.svelte';
  import PendingDrafts from './PendingDrafts.svelte';
  import LanguageSelect from './LanguageSelect.svelte';
  import SponsorLink from './SponsorLink.svelte';
  import SignOut from './SignOut.svelte';

  let {
    session,
    authProblem = null,
    signedOut = null,
    invalidReason = null,
    navigate,
  }: {
    /** 已登入時的憑證（只在記憶體） */
    session: Session | null;
    /** 登入失敗（含自動靜默登入失敗）：顯示原因與登入按鈕，不再自動轉址 */
    authProblem?: { error: string; needsInteraction: boolean } | null;
    /** 剛登出並清除本機資料：revoked＝也撤銷了授權、local＝只清除本機（沒有登入）、unrevoked＝撤銷授權失敗 */
    signedOut?: string | null;
    /** 網址無法開啟筆記的原因 */
    invalidReason?: string | null;
    navigate: (url: string, hint?: VaultHint | null) => void;
  } = $props();

  const drive = $derived(new DriveClient(() => session?.token ?? ''));
  const browser = $derived(createDriveBrowser(drive));
  /** 登入的帳號 email（Drive about.get）；也當作開啟筆記網址的帳號提示 */
  let email = $state('');
  let picker = $state<'vault' | 'note' | null>(null);
  let recentVaults = $state.raw(prefs.recentVaults());
  let publicComputer = $state(isPublicComputer());

  onMount(() => {
    if (!session) return;
    drive
      .getUser()
      .then((user) => {
        email = user.email;
        // 記下「用過」與帳號提示：之後打開首頁自動靜默登入（7.1）
        prefs.homeAccount = { email: user.email || null };
      })
      .catch(() => {
        // 讀不到帳號也能用，只是下次多帳號時可能要自己選帳號
        prefs.homeAccount = { email: null };
      });
  });

  function signInWithGoogle() {
    beginRedirectSignIn({ returnTo: '/', loginHint: prefs.homeAccount?.email ?? null, silent: false });
  }

  /** 憑證約一小時過期：過期了先靜默重新登入（回到首頁），再開選擇視窗 */
  function openPicker(kind: 'vault' | 'note') {
    if (!session || session.expiresAt < Date.now() + 60_000) {
      beginRedirectSignIn({ returnTo: '/', loginHint: email || (prefs.homeAccount?.email ?? null), silent: true });
      return;
    }
    picker = kind;
  }

  /** 開 vault：沒有 .obsidian 的資料夾（使用者已在選擇視窗確認過）記成手動指定的 vault，只記在這台電腦 */
  function openVault(folder: FolderCrumb, hasObsidian: boolean): null {
    if (!hasObsidian) prefs.addManualVault(folder.id);
    picker = null;
    navigate(vaultUrl(folder.id, email || null), { vaultId: folder.id, vaultName: folder.name, filePath: '' });
    return null;
  }

  /** 開筆記：和從 Drive 開啟一樣，由編輯器往上找所屬的 vault */
  function openNote(note: PickerEntry) {
    picker = null;
    navigate(noteUrl({ vaultId: null, fileId: note.id, userId: email || null }));
  }

  /** 使用說明：站內切換（不重新載入，登入狀態還在）；Ctrl＋點擊照瀏覽器預設開新分頁 */
  function openHelp(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    // 連結本身的網址（可能帶 #錨點，例如直接跳到「第一次使用」）
    const link = event.currentTarget as HTMLAnchorElement;
    navigate(link.pathname + link.hash);
  }

  function openRecent(vault: { id: string; name: string }) {
    navigate(vaultUrl(vault.id, email || null), { vaultId: vault.id, vaultName: vault.name, filePath: '' });
  }
</script>

<main>
  <header class="brand">
    <img src="/icons/icon.svg" alt="" width="40" height="40" />
    <h1>MD-Editor</h1>
    <p class="lead">{t('在 Google 雲端硬碟上直接編輯 Obsidian 筆記')}</p>
    <!-- 使用說明（/help）：不用登入也能看，朋友第一次使用前先讀 -->
    <div class="brand-links">
    <a class="help-link" href="/help" onclick={openHelp}>
      <BookOpen size={16} strokeWidth={1.75} aria-hidden="true" />{t('使用說明')}
    </a>
    <LanguageSelect />
    <SponsorLink />
    </div>
  </header>

  {#if invalidReason}
    <p class="result" role="alert">{t('這個網址無法開啟筆記：{0}。', invalidReason)}</p>
  {/if}
  {#if signedOut}
    <p class="result" role="status">
      {t('✓ 已登出，並清除這台電腦上的 MD-Editor 資料{0}。Google 帳號本身沒有登出；在別人的電腦上，請記得也登出 Google。', signedOut === 'revoked' ? t('，也撤銷了 Google 授權') : '')}
    </p>
    {#if signedOut === 'unrevoked'}
      <!-- 登入已過期，Google 不接受撤銷：請使用者自己移除（重試也不會成功） -->
      <p class="result" role="alert">
        {t('Google 授權沒有撤銷成功（登入可能已過期）。請到')}
        <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">{t('Google 帳戶的「第三方連結」')}</a>
        {t('移除 MD-Editor 的存取權。')}
      </p>
    {/if}
  {/if}

  {#if session}
    <section class="card" aria-labelledby="open-title">
      <div class="card-head">
        <h2 id="open-title">{t('開啟')}</h2>
        {#if email}<span class="account" title={t('目前登入的 Google 帳號')}>{email}</span>{/if}
      </div>
      <div class="choices">
        <button type="button" class="choice" onclick={() => openPicker('vault')}>
          <Vault size={22} strokeWidth={1.75} aria-hidden="true" />
          <span><strong>{t('開啟 vault…')}</strong><small>{t('選擇雲端硬碟上的 vault 根目錄，瀏覽整個 vault')}</small></span>
        </button>
        <button type="button" class="choice" onclick={() => openPicker('note')}>
          <FileText size={22} strokeWidth={1.75} aria-hidden="true" />
          <span><strong>{t('開啟筆記…')}</strong><small>{t('選擇一篇 .md 筆記，會自動判斷所屬的 vault')}</small></span>
        </button>
      </div>

      {#if recentVaults.length > 0}
        <h3>{t('最近用過的 vault')}</h3>
        <ul class="recent">
          {#each recentVaults as vault (vault.id)}
            <li>
              <button type="button" onclick={() => openRecent(vault)}>
                <Vault size={16} strokeWidth={1.75} aria-hidden="true" />{vault.name}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    <p class="note">{t('也可以在 Google 雲端硬碟對')} <code>.md</code> {t('檔按右鍵 →「開啟工具」→ MD-Editor。')}</p>
  {:else}
    <section class="card">
      {#if authProblem && !authProblem.needsInteraction}
        <p class="result" role="alert">{t('登入失敗：{0}。請再試一次；如果一直失敗，確認這個帳號已加入 OAuth 測試使用者。', authProblem.error)}</p>
      {/if}
      <p>{t('登入 Google 帳號後，可以直接選擇雲端硬碟上的 vault 或筆記來編輯。第一次登入也會讓 MD-Editor 出現在雲端硬碟的「開啟工具」選單。')}</p>
      <p class="first-time">
        {t('第一次使用？請先看')}<a href="/help#3" onclick={openHelp}>{t('使用說明的「第一次使用」')}</a>{t('：登入時會出現「Google 尚未驗證這個應用程式」的警告，照說明操作即可。')}
      </p>
      <button type="button" class="primary" onclick={signInWithGoogle}>
        <LogIn size={18} strokeWidth={1.75} aria-hidden="true" />{t('用 Google 帳號登入')}
      </button>
      <!-- 第一次使用的人最擔心的事：會不會動到 vault（規格書 3.5 鐵則的白話版，只寫做得到的事） -->
      <div class="promise">
        <ShieldCheck size={18} strokeWidth={1.75} aria-hidden="true" />
        <p>
          {t('MD-Editor 只會寫入你正在編輯的筆記、你要求建立的筆記或資料夾，以及你貼上的附件。不會碰')} <code>.obsidian</code>
          {t('設定，也不會刪除、移動或重新命名任何檔案；App 自己的設定只存在這個瀏覽器。')}
        </p>
      </div>
    </section>
  {/if}

  <PendingDrafts />

  <!-- 這台電腦的設定：公用電腦模式和登出清除放在一起（都和「在別人的電腦上用」有關） -->
  <section class="card device" aria-labelledby="device-title">
    <h2 id="device-title">{t('這台電腦')}</h2>
    <label class="public">
      <input type="checkbox" bind:checked={publicComputer} onchange={() => setPublicComputer(publicComputer)} />
      <span>
        <strong>{t('這是公用電腦')}</strong>
        <small>{t('筆記內容、索引、操作記錄和最近用過的 vault 都不留在這台電腦，關掉分頁就清除；還沒上傳的修改會暫存到上傳為止')}</small>
      </span>
    </label>
    {#if !signedOut}
      <div class="sign-out"><SignOut token={() => session?.token ?? null} /></div>
    {/if}
  </section>
</main>

{#if picker && session}
  <DrivePicker
    mode={picker}
    {browser}
    onpickvault={openVault}
    onpicknote={openNote}
    onclose={() => (picker = null)}
  />
{/if}

<style>
  main {
    display: grid;
    align-content: start;
    justify-items: center;
    gap: 1rem;
    min-height: 100%;
    padding: clamp(2rem, 8vh, 5rem) 16px 2rem;
    text-align: center;
  }

  .brand {
    display: grid;
    justify-items: center;
    gap: 0.375rem;
  }

  h1 {
    margin: 0.25rem 0 0;
    font-size: 1.5rem;
    font-weight: 600;
  }

  .lead {
    color: var(--text-muted);
  }

  /* 品牌下方一列：使用說明、介面語言、贊助；手機放不下時換行 */
  .brand-links {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 0.5rem;
  }

  /* 使用說明：品牌下方的次要連結（不搶「登入」與「開啟」的主角） */
  .help-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 4px 12px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 1em;
    color: var(--text-normal);
    font-size: 0.875rem;
    text-decoration: none;
  }

  .help-link:hover {
    border-color: var(--interactive-accent);
  }

  .help-link :global(svg) {
    color: var(--text-accent);
  }

  .first-time {
    font-size: 0.875rem;
  }

  .first-time a {
    color: var(--text-accent);
  }

  p {
    max-width: 36rem;
    margin: 0;
    color: var(--text-muted);
    line-height: 1.6;
  }

  .result {
    color: var(--text-normal);
  }

  .card {
    display: grid;
    gap: 1rem;
    width: min(36rem, 100%);
    padding: 1.25rem;
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-primary);
    text-align: left;
  }

  .card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  h3 {
    margin: 0.25rem 0 -0.5rem;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .account {
    overflow: hidden;
    max-width: 100%;
    color: var(--text-muted);
    font-size: 0.8125rem;
    text-overflow: ellipsis;
  }

  /* 兩個主要選擇：桌機並排，手機上下排 */
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.75rem;
  }

  .choice {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-secondary);
    color: var(--text-normal);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .choice:hover {
    border-color: var(--interactive-accent);
  }

  .choice :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--text-accent);
  }

  .choice span {
    display: grid;
    gap: 0.25rem;
  }

  .choice small {
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .recent {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .recent button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 4px 12px;
    border: 1px solid var(--background-modifier-border);
    /* DESIGN.md 的 pill（1em），和標籤同一套圓角 */
    border-radius: 1em;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .recent button:hover {
    border-color: var(--text-muted);
  }

  .recent :global(svg) {
    color: var(--text-accent);
  }

  .note {
    font-size: 0.875rem;
  }

  code {
    font-family: var(--font-monospace);
  }

  .primary {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    gap: 8px;
    min-height: 40px;
    padding: 8px 18px;
    border: 0;
    border-radius: 6px;
    background: var(--interactive-accent);
    color: var(--text-on-accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .primary:hover {
    background: var(--interactive-accent-hover);
  }

  .sign-out {
    margin-left: -6px;
  }

  /* 「不會動你的 vault」說明：淡色底，在登入按鈕下面 */
  .promise {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--background-secondary);
  }

  .promise :global(svg) {
    flex: none;
    margin-top: 3px;
    color: var(--text-accent);
  }

  .promise p {
    font-size: 0.875rem;
  }

  /* 這台電腦：公用電腦模式（N-SEC-8）＋登出並清除本機資料（N-SEC-7） */
  .device {
    gap: 0.75rem;
  }

  .public {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    color: var(--text-normal);
    line-height: 1.5;
    text-align: left;
    cursor: pointer;
  }

  .public span {
    display: grid;
    gap: 2px;
  }

  .public strong {
    font-size: 0.875rem;
    font-weight: 600;
  }

  .public small {
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .public input {
    margin-top: 0.25em;
    accent-color: var(--interactive-accent);
  }

  button:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }
</style>
