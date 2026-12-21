<!--
  衝突對話框（規格書 F-CONF-6）：左右並排比對「我的版本」與「Drive 上的版本」，三個選擇：
  保留我的版本（覆蓋 Drive）、保留 Drive 上的版本（捨棄我的修改）、手動合併（逐段挑選，也可直接修改結果）。
  使用者做出決定之前兩邊都不覆蓋（F-CONF-7）。只由使用者按按鈕開啟，不會在打字時自己跳出來（F-ED-6）。
  兩個版本一律用文字標示，不只靠顏色（螢幕閱讀器也唸得出是哪一個版本）。
  會丟掉使用者內容的兩個動作都先確認（2026-10-23 critique）：
  - 「保留 Drive 上的版本」：先在對話框裡確認一次；換掉之後編輯器還會提供「找回我的修改」
  - 手動合併時，合併結果被手動改過，再改選上面的選項會重新產生結果：先確認，不悄悄蓋掉
  合併結果用小型 CodeMirror 編輯器（merge-view.ts），依來源替每一行上底色：米色＝來自我的、淺藍＝來自 Drive 上的
  （2026-11-01 使用者要求，方便看出異動的是哪幾行）。
-->
<script lang="ts">
  import { dateLocale, t } from '../i18n';
  import { X } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { diffLines, type DiffHunk, type MergeChoice, type MergeResult, mergeWithOrigins } from '../sync/diff';
  import { createMergeView, type MergeView } from './merge-view';

  let {
    mine,
    theirs,
    remoteTime = null,
    busy = false,
    error = '',
    onkeepmine,
    ontakeremote,
    onmerge,
    onclose,
  }: {
    mine: string;
    theirs: string;
    remoteTime?: Date | null;
    busy?: boolean;
    error?: string;
    onkeepmine: () => void;
    ontakeremote: () => void;
    onmerge: (text: string) => void;
    onclose: () => void;
  } = $props();

  /** 相同的段落超過這麼多行時，只顯示頭尾 */
  const CONTEXT = 3;

  let dialog = $state<HTMLDialogElement | null>(null);
  let mode = $state<'compare' | 'merge'>('compare');
  const hunks = $derived(diffLines(mine, theirs));
  type ChangeHunk = Extract<DiffHunk, { kind: 'change' }>;
  const changes = $derived(hunks.filter((hunk): hunk is ChangeHunk => hunk.kind === 'change'));
  const changeCount = $derived(changes.length);
  let choices = $state<MergeChoice[]>([]);
  let merged = $state('');
  /** 依目前的選項組出的合併結果（含每一行的來源，給合併結果上色） */
  let result = $state.raw<MergeResult>({ text: '', origins: [], starts: [] });
  /** 合併結果編輯器的容器與編輯器本身 */
  let mergeHost = $state<HTMLElement | null>(null);
  let mergeView: MergeView | null = null;
  /** 按了「保留 Drive 上的版本」，等使用者確認 */
  let confirmRemote = $state(false);
  /** 合併結果被手動改過（改選選項會重新產生結果，要先確認） */
  let handEdited = $state(false);
  /** 手動改過結果之後改選的選項，等使用者確認 */
  let pendingChoice = $state.raw<{ index: number; choice: MergeChoice } | null>(null);

  $effect(() => {
    dialog?.showModal();
  });

  // 進入手動合併時建立合併結果的編輯器，離開（返回比對、關閉）時移除
  $effect(() => {
    if (!mergeHost) return;
    const view = createMergeView(mergeHost, {
      text: untrack(() => merged),
      origins: untrack(() => result.origins),
      label: t('合併結果（可以直接修改）'),
      onUserEdit: (text) => {
        merged = text;
        handEdited = true;
      },
    });
    mergeView = view;
    return () => {
      view.destroy();
      mergeView = null;
    };
  });

  /** 依目前的選項重新產生合併結果（文字與每一行的來源） */
  function regenerate() {
    result = mergeWithOrigins(hunks, choices);
    merged = result.text;
    mergeView?.setContent(result.text, result.origins);
  }

  /** 合併結果捲到第 index 處不同 */
  function showInResult(index: number) {
    mergeView?.scrollToLine(result.starts[index] ?? 0);
  }

  function startMerge() {
    choices = changes.map((): MergeChoice => 'mine');
    regenerate();
    handEdited = false;
    pendingChoice = null;
    confirmRemote = false;
    mode = 'merge';
  }

  function choose(index: number, choice: MergeChoice) {
    choices[index] = choice;
    regenerate();
    handEdited = false;
    pendingChoice = null;
    // 讓剛改選的那一處出現在合併結果裡，馬上看得到結果
    showInResult(index);
  }

  /** 點選項：合併結果手動改過時先擋下來確認（radio 維持原本的選擇） */
  function clickChoice(event: MouseEvent, index: number, choice: MergeChoice) {
    if (!handEdited || choices[index] === choice) return;
    event.preventDefault();
    pendingChoice = { index, choice };
  }

  /** 相同段落的顯示方式：前後的不同之處附近各留幾行，中間收合 */
  function sameView(lines: string[], index: number) {
    const first = index === 0;
    const last = index === hunks.length - 1;
    const keepHead = first ? 0 : CONTEXT;
    const keepTail = last ? 0 : CONTEXT;
    if (lines.length <= keepHead + keepTail + 1) return { head: lines, hidden: 0, tail: [] as string[] };
    return { head: lines.slice(0, keepHead), hidden: lines.length - keepHead - keepTail, tail: lines.slice(lines.length - keepTail) };
  }

  /** 第幾個不同之處（只算 change 段落） */
  function changeIndex(hunk: ChangeHunk): number {
    return changes.indexOf(hunk);
  }

  function formatTime(date: Date): string {
    return date.toLocaleString(dateLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  const CHOICES: [MergeChoice, string][] = [
    ['mine', t('用我的')],
    ['theirs', t('用 Drive 上的')],
    ['both', t('兩者都要（我的在前）')],
    ['bothTheirsFirst', t('兩者都要（我的在後）')],
  ];
</script>

{#snippet lines(list: string[], kind: 'same' | 'mine' | 'theirs')}
  {#if list.length === 0 && kind !== 'same'}
    <div class="line empty">{t('（沒有這幾行）')}</div>
  {:else}
    {#each list as line, i (i)}
      <div class="line {kind}">{line || ' '}</div>
    {/each}
  {/if}
{/snippet}

<dialog
  bind:this={dialog}
  class="conflict"
  aria-labelledby="conflict-title"
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
>
  <header>
    <div class="heading">
      <h2 id="conflict-title">{mode === 'compare' ? t('比對兩個版本') : t('手動合併')}</h2>
      <button type="button" class="icon-button" aria-label={t('關閉（之後可以再打開）')} title={t('關閉')} onclick={onclose}>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
    <p>
      {#if mode === 'compare'}
        {t('左邊是這個頁面上的版本（你的修改），右邊是 Drive 上目前的版本{0}，共 {1} 處不同。做出選擇之前，兩邊都不會被覆蓋。', remoteTime ? t('（{0} 被別的裝置修改）', formatTime(remoteTime)) : '', changeCount)}
      {:else}
        {t('每一處不同都可以選要用哪個版本；下方的合併結果也可以直接修改。改選上面的選項會重新產生合併結果。')}
      {/if}
    </p>
  </header>

  <div class="body">
    {#if mode === 'compare'}
      <div class="columns column-heads">
        <span class="tag mine">{t('我的版本（這個頁面）')}</span>
        <span class="tag theirs">{t('Drive 上的版本')}</span>
      </div>
      {#each hunks as hunk, index (index)}
        {#if hunk.kind === 'same'}
          {@const view = sameView(hunk.lines, index)}
          <div class="columns same">
            <div>
              {@render lines(view.head, 'same')}
              {#if view.hidden > 0}<div class="line folded">{t('⋯ 相同的 {0} 行', view.hidden)}</div>{/if}
              {@render lines(view.tail, 'same')}
            </div>
            <div>
              {@render lines(view.head, 'same')}
              {#if view.hidden > 0}<div class="line folded">{t('⋯ 相同的 {0} 行', view.hidden)}</div>{/if}
              {@render lines(view.tail, 'same')}
            </div>
          </div>
        {:else}
          <div class="columns change" role="group" aria-label={t('第 {0} 處不同', changeIndex(hunk) + 1)}>
            <div><span class="sr-only">{t('我的版本：')}</span>{@render lines(hunk.mine, 'mine')}</div>
            <div><span class="sr-only">{t('Drive 上的版本：')}</span>{@render lines(hunk.theirs, 'theirs')}</div>
          </div>
        {/if}
      {/each}
    {:else}
      {#each changes as hunk, index (index)}
        <fieldset class="choice">
          <legend>{t('第 {0} 處不同', index + 1)}</legend>
          <div class="columns">
            <div><span class="tag mine">{t('我的')}</span>{@render lines(hunk.mine, 'mine')}</div>
            <div><span class="tag theirs">{t('Drive 上的')}</span>{@render lines(hunk.theirs, 'theirs')}</div>
          </div>
          <div class="options">
            {#each CHOICES as [value, label] (value)}
              <label>
                <input
                  type="radio"
                  name="choice-{index}"
                  {value}
                  checked={choices[index] === value}
                  onclick={(event) => clickChoice(event, index, value)}
                  onchange={() => choose(index, value)}
                />
                {label}
              </label>
            {/each}
            <button type="button" class="jump" onclick={() => showInResult(index)}>{t('在合併結果中顯示')}</button>
          </div>
        </fieldset>
      {/each}
      <div class="result">
        <div class="result-head">
          <span>{t('合併結果（可以直接修改）')}</span>
          <!-- 底色的說明：色塊之外也用文字寫出來 -->
          <span class="legend"><i class="swatch mine"></i>{t('來自我的')}<i class="swatch theirs"></i>{t('來自 Drive 上的')}</span>
        </div>
        <div bind:this={mergeHost}></div>
      </div>
    {/if}
  </div>

  <footer>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if mode === 'compare' && confirmRemote}
      <p class="note warning" role="alert">
        {t('這會用 Drive 上的版本取代你在這個頁面的修改。換掉之後，右下角會出現「找回我的修改」，關閉這個分頁之前都可以找回（也可以按 Ctrl+Z）。')}
      </p>
      <div class="actions">
        <button type="button" class="text-button" disabled={busy} onclick={() => (confirmRemote = false)}>{t('取消')}</button>
        <button type="button" class="text-button danger" disabled={busy} onclick={ontakeremote}>{t('確定改用 Drive 上的版本')}</button>
      </div>
    {:else if mode === 'compare'}
      <p class="note">{t('選「保留我的版本」時，Drive 上被覆蓋的內容仍可從 Google Drive 的「版本記錄」找回。')}</p>
      <div class="actions">
        <button type="button" class="text-button" disabled={busy} onclick={() => (confirmRemote = true)}>{t('保留 Drive 上的版本…')}</button>
        <button type="button" class="text-button" disabled={busy} onclick={startMerge}>{t('手動合併…')}</button>
        <button type="button" class="text-button primary" disabled={busy} onclick={onkeepmine}>{t('保留我的版本')}</button>
      </div>
    {:else if pendingChoice}
      <p class="note warning" role="alert">
        {t('你手動改過下方的合併結果。改選第 {0} 處會重新產生合併結果，你手動改的內容會被取代。', pendingChoice.index + 1)}
      </p>
      <div class="actions">
        <button type="button" class="text-button" onclick={() => (pendingChoice = null)}>{t('保留我改的內容')}</button>
        <button type="button" class="text-button danger" onclick={() => pendingChoice && choose(pendingChoice.index, pendingChoice.choice)}>{t('改選並重新產生')}</button>
      </div>
    {:else}
      <p class="note">{t('使用合併結果後會存回 Drive；Drive 上原本的內容仍可從「版本記錄」找回。')}</p>
      <div class="actions">
        <button type="button" class="text-button" disabled={busy} onclick={() => (mode = 'compare')}>{t('返回比對')}</button>
        <button type="button" class="text-button primary" disabled={busy} onclick={() => onmerge(merged)}>{t('使用合併結果')}</button>
      </div>
    {/if}
  </footer>
</dialog>

<style>
  .conflict {
    display: flex;
    flex-direction: column;
    width: min(72rem, calc(100vw - 32px));
    max-width: none;
    height: min(48rem, calc(100dvh - 32px));
    max-height: none;
    padding: 0;
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-primary);
    color: var(--text-normal);
    box-shadow: var(--shadow-overlay);
  }

  .conflict::backdrop {
    background: var(--scrim);
  }

  header,
  footer {
    flex: none;
    padding: 14px 20px;
  }

  header {
    border-bottom: 1px solid var(--background-modifier-border);
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    border-top: 1px solid var(--background-modifier-border);
    background: var(--background-secondary);
  }

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  p {
    margin: 0;
  }

  header p {
    margin-top: 4px;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 12px 20px 20px;
  }

  .columns {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .column-heads {
    position: sticky;
    top: -12px;
    z-index: 1;
    padding: 8px 0;
    background: var(--background-primary);
  }

  .tag {
    display: inline-block;
    padding: 1px 8px;
    border-radius: 4px;
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .tag.mine {
    background: var(--diff-mine-bg);
  }

  .tag.theirs {
    background: var(--diff-theirs-bg);
  }

  .line {
    min-height: 1.5em;
    padding: 0 8px;
    font-family: var(--font-monospace);
    font-size: 0.8125rem;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .line.same {
    color: var(--text-muted);
  }

  .line.mine {
    background: var(--diff-mine-bg);
  }

  .line.theirs {
    background: var(--diff-theirs-bg);
  }

  .line.empty,
  .line.folded {
    color: var(--text-muted);
    font-family: var(--font-interface);
    font-style: italic;
  }

  .change {
    margin: 4px 0;
  }

  .choice {
    margin: 0 0 12px;
    padding: 8px 12px 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
  }

  .choice legend {
    padding: 0 4px;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .choice .tag {
    margin-bottom: 4px;
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin-top: 8px;
    font-size: 0.875rem;
  }

  .options label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  /* 「在合併結果中顯示」：放在選項列最右邊的低調文字按鈕 */
  .jump {
    margin-left: auto;
    padding: 2px 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-accent);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .jump:hover {
    background: var(--background-modifier-hover);
  }

  .result {
    display: grid;
    gap: 6px;
    font-size: 0.875rem;
  }

  .result-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 16px;
    font-weight: 600;
  }

  /* 底色圖例：色塊＋文字 */
  .legend {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 400;
  }

  .swatch {
    display: inline-block;
    width: 0.9em;
    height: 0.9em;
    border-left: 3px solid;
    border-radius: 2px;
    vertical-align: -0.1em;
  }

  .swatch.mine {
    border-left-color: var(--diff-mine-bar);
    background: var(--diff-mine-bg);
  }

  .swatch.theirs {
    margin-left: 8px;
    border-left-color: var(--diff-theirs-bar);
    background: var(--diff-theirs-bg);
  }

  .note {
    flex: 1 1 20rem;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  /* 確認會丟掉內容的動作：琥珀色說明（狀態語意色，只用在衝突流程） */
  .note.warning {
    color: var(--status-warning);
    font-size: 0.875rem;
  }

  .text-button.danger {
    border-color: var(--status-danger);
    color: var(--status-danger);
    font-weight: 600;
  }

  .text-button.danger:hover:not(:disabled) {
    background: var(--background-modifier-hover);
  }

  .error {
    flex-basis: 100%;
    color: var(--status-danger);
    font-size: 0.875rem;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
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

  .text-button.primary {
    border-color: var(--interactive-accent);
    background: var(--interactive-accent);
    color: var(--text-on-accent);
    font-weight: 600;
  }

  .text-button.primary:hover:not(:disabled) {
    border-color: var(--interactive-accent-hover);
    background: var(--interactive-accent-hover);
  }

  .text-button:hover:not(:disabled) {
    border-color: var(--text-muted);
  }

  .text-button:disabled {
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

  .icon-button:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .text-button:focus-visible,
  .icon-button:focus-visible,
  .jump:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  @media (max-width: 640px) {
    .columns {
      grid-template-columns: 1fr;
    }
  }

  /* 手機：對話框占滿整個畫面（避開瀏海與底部手勢列），內容自己捲動；網址列伸縮時高度用 dvh 才不會被切掉 */
  @media (max-width: 600px) {
    .conflict {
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
