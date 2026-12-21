<!--
  操作記錄面板（鐵則 S-22）：點狀態列的「安全狀態」打開，列出 App 最近對 Drive 做的寫入
  （時間、動作、檔案、大小變化），每一筆都能連到那個檔案在 Drive 的頁面查看版本記錄。
  預設只看目前這篇，可以切換成全部。記錄只存在這台電腦（sync/oplog.ts）。
-->
<script lang="ts">
  import { dateLocale, t } from '../i18n';
  import { ExternalLink, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import { ACTION_LABEL, type OpEntry, opLog, sizeChange } from '../sync/oplog';

  let {
    fileId,
    onclose,
  }: {
    /** 目前這篇（「只看這篇」用）；新筆記建立前是空字串 */
    fileId: string;
    onclose: () => void;
  } = $props();

  let entries = $state.raw<OpEntry[] | null>(null);
  let failed = $state(false);
  let onlyThis = $state(true);
  let panel = $state<HTMLDivElement | null>(null);

  const shown = $derived((entries ?? []).filter((entry) => !onlyThis || !fileId || entry.fileId === fileId));

  onMount(() => {
    opLog
      .list(200)
      .then((list) => (entries = list))
      .catch(() => {
        failed = true;
        entries = [];
      });
    void tick().then(() => panel?.focus());
  });

  function formatTime(at: number): string {
    return new Date(at).toLocaleString(dateLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  const driveUrl = (entry: OpEntry) =>
    entry.action === 'create-folder'
      ? `https://drive.google.com/drive/folders/${encodeURIComponent(entry.fileId)}`
      : `https://drive.google.com/file/d/${encodeURIComponent(entry.fileId)}/view`;

  function onKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onclose();
    }
  }
</script>

<svelte:window
  onmousedown={(event) => {
    if (panel && !panel.contains(event.target as Node)) onclose();
  }}
/>

<div bind:this={panel} class="panel" role="dialog" aria-label={t('操作記錄')} tabindex="-1" onkeydown={onKey}>
  <header>
    <h2>{t('操作記錄')}</h2>
    {#if fileId}
      <label class="filter">
        <input type="checkbox" bind:checked={onlyThis} />{t('只看這篇')}
      </label>
    {/if}
    <button type="button" class="close" aria-label={t('關閉')} title={t('關閉（Esc）')} onclick={onclose}>
      <X size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>
  <p class="intro">{t('MD-Editor 對 Google Drive 做的每一次寫入都記在這台電腦（保留 90 天）。檔案改壞時，可以到 Drive 的「版本記錄」還原。')}</p>
  {#if entries === null}
    <p class="empty">{t('讀取中…')}</p>
  {:else if failed}
    <p class="empty">{t('這個瀏覽器無法讀取操作記錄（可能禁止了網站資料）。')}</p>
  {:else if shown.length === 0}
    <p class="empty">{onlyThis && fileId ? t('這篇筆記還沒有被 MD-Editor 寫入過。') : t('還沒有任何寫入。')}</p>
  {:else}
    <ol>
      {#each shown as entry (entry.id)}
        <li>
          <div class="line">
            <span class="time">{formatTime(entry.at)}</span>
            <span class="action">{ACTION_LABEL[entry.action]}</span>
            <span class="size">{sizeChange(entry)}</span>
          </div>
          <div class="line">
            <span class="path" title={entry.path}>{entry.path}</span>
            <a href={driveUrl(entry)} target="_blank" rel="noopener noreferrer" title={t('在 Google Drive 開啟，從「版本記錄」可以看到每一個版本')}>
              <ExternalLink size={13} strokeWidth={1.75} aria-hidden="true" />{t('版本記錄')}
            </a>
          </div>
        </li>
      {/each}
    </ol>
  {/if}
</div>

<style>
  .panel {
    position: fixed;
    left: 12px;
    bottom: 36px;
    z-index: 25;
    display: flex;
    flex-direction: column;
    width: min(30rem, calc(100vw - 24px));
    max-height: min(28rem, 70vh);
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
    outline: none;
  }

  header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 8px 4px 14px;
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .filter {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .filter input {
    accent-color: var(--interactive-accent);
  }

  .close {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .close:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .intro,
  .empty {
    margin: 0 14px 8px;
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .empty {
    font-size: 0.8125rem;
  }

  ol {
    margin: 0;
    padding: 0 6px 8px;
    overflow: auto;
    list-style: none;
  }

  li {
    padding: 6px 8px;
    border-top: 1px solid var(--background-modifier-border);
    font-size: 0.8125rem;
  }

  .line {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }

  .time,
  .size {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .size {
    margin-left: auto;
  }

  .action {
    font-weight: 600;
  }

  .path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  a {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--text-accent);
    font-size: 0.75rem;
    text-decoration: none;
    white-space: nowrap;
  }

  a:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .close {
      width: 40px;
      height: 40px;
    }
  }

  /* 手機：左右各留 8px，放在狀態列（含底部手勢列）上方 */
  @media (max-width: 768px) {
    .panel {
      left: 8px;
      width: calc(100vw - 16px);
      bottom: calc(env(safe-area-inset-bottom) + 52px);
      max-height: calc(var(--viewport-height, 100dvh) - 120px);
    }
  }
</style>
