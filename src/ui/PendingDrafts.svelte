<!--
  首頁：列出還沒存回 Drive 的本機草稿（規格書 F-OFF-4）。
  「開啟」回到那篇筆記，由編輯器還原草稿並讓使用者決定存回或捨棄（存回前一樣會檢查衝突）；
  還沒在 Drive 建立的新筆記，「開啟」回到新筆記頁面，存回時才建立檔案（一樣先檢查同名檔案）。
  「捨棄」只刪除這台電腦上的草稿，不會動到 Drive 上的檔案。
-->
<script lang="ts">
  import { dateLocale, t } from '../i18n';
  import { History } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { openUrl } from '../drive/state';
  import { newNoteUrl } from './routes';
  import { type Draft, draftStore } from '../sync/drafts';

  let drafts = $state<Draft[]>([]);
  let confirming = $state<string | null>(null);
  let failed = $state('');

  onMount(() => {
    draftStore
      .list()
      .then((list) => (drafts = list))
      .catch(() => undefined);
  });

  async function discard(fileId: string) {
    if (confirming !== fileId) {
      confirming = fileId;
      return;
    }
    try {
      await draftStore.delete(fileId);
      drafts = drafts.filter((draft) => draft.fileId !== fileId);
      failed = '';
    } catch (error) {
      failed = t('無法捨棄：{0}', error instanceof Error ? error.message : String(error));
    } finally {
      confirming = null;
    }
  }

  function formatDateTime(time: number): string {
    return new Date(time).toLocaleString(dateLocale(), {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
</script>

{#if drafts.length > 0}
  <section class="pending" aria-labelledby="pending-title">
    <h2 id="pending-title">
      <History size={16} aria-hidden="true" />
      {t('有 {0} 篇筆記的修改尚未上傳', drafts.length)}
    </h2>
    <p class="hint">{t('這些修改存在這台電腦上。開啟後可以選擇存回 Drive 或捨棄。')}</p>
    <ul>
      {#each drafts as draft (draft.fileId)}
        <li>
          <span class="name" title={draft.name}>{draft.name || t('（未命名）')}{draft.newNote ? t('（新筆記，尚未建立）') : ''}</span>
          <span class="time">{formatDateTime(draft.updatedAt)}</span>
          <a class="text-button" href={draft.newNote ? newNoteUrl(draft.newNote, draft.userId) : openUrl(draft)}>{t('開啟')}</a>
          <button type="button" class="text-button" onclick={() => discard(draft.fileId)}>
            {confirming === draft.fileId ? t('確定捨棄？') : t('捨棄')}
          </button>
        </li>
      {/each}
    </ul>
    {#if failed}<p class="error" role="alert">{failed}</p>{/if}
  </section>
{/if}

<style>
  /* 和首頁的卡片同寬，左右邊界對齊 */
  .pending {
    width: min(100%, 36rem);
    margin-top: 0.5rem;
    padding: 12px 16px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-secondary);
    text-align: left;
  }

  h2 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  h2 > :global(svg) {
    color: var(--status-warning);
  }

  .hint {
    margin: 4px 0 8px;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  ul {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }

  .name {
    flex: 1 1 10rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .time {
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }

  .text-button {
    padding: 2px 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-decoration: none;
    cursor: pointer;
  }

  .text-button:hover {
    border-color: var(--text-muted);
  }

  .text-button:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  .error {
    margin: 8px 0 0;
    color: var(--status-danger);
    font-size: 0.875rem;
  }
</style>
