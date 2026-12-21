<!--
  招牌設計「安全狀態」（DESIGN.md、.impeccable/surfaces/index-html.md）：
  狀態列最左邊，一律用圖示＋文字說明這篇筆記有沒有安全存回 Drive（F-SAVE-4），不只靠顏色。
  已儲存是常態，保持低調；狀態語意色只用在這裡。
-->
<script lang="ts">
  import { dateLocale, t } from '../i18n';
  import { CircleCheck, CloudOff, History, LoaderCircle, Lock, LogIn, RefreshCw, TriangleAlert } from '@lucide/svelte';
  import type { Component } from 'svelte';
  import type { SaveStatus } from '../sync/autosave';

  let {
    status,
    readOnly = false,
    lastSavedAt = null,
    localDraft = true,
  }: { status: SaveStatus; readOnly?: boolean; lastSavedAt?: Date | null; localDraft?: boolean } = $props();

  type Tone = 'quiet' | 'active' | 'warning' | 'danger';

  const view = $derived.by((): { icon: Component; text: string; tone: Tone; spin?: boolean; spoken?: string } => {
    if (readOnly) return { icon: Lock, text: t('唯讀，不會寫入 Drive'), tone: 'quiet' };
    switch (status.kind) {
      case 'saved':
        return {
          icon: CircleCheck,
          text: lastSavedAt ? t('已儲存 {0}', formatTime(lastSavedAt)) : t('已儲存'),
          tone: 'quiet',
        };
      case 'saving':
        return { icon: LoaderCircle, text: t('儲存中…'), tone: 'active', spin: true };
      case 'offline':
        // 草稿寫得進這台電腦時，關閉分頁也不會遺失（F-OFF-2）
        return localDraft
          ? { icon: CloudOff, text: t('離線：修改已存在這台電腦，網路恢復後自動上傳'), tone: 'warning' }
          : { icon: CloudOff, text: t('離線：網路恢復後自動上傳，請先不要關閉這個分頁'), tone: 'warning' };
      case 'retrying':
        return {
          icon: RefreshCw,
          text: t('儲存失敗（{0} 秒後重試）', Math.round(status.retryInMs / 1000)),
          spoken: t('儲存失敗，稍後自動重試'),
          tone: 'danger',
        };
      case 'conflict':
        return { icon: TriangleAlert, text: t('衝突：已暫停自動儲存'), tone: 'danger' };
      case 'unauthorized':
        return { icon: LogIn, text: t('登入已過期：已暫停自動儲存'), tone: 'danger' };
      case 'confirm':
        return { icon: TriangleAlert, text: t('等待確認：已暫停自動儲存'), tone: 'warning' };
      case 'blocked':
        return { icon: TriangleAlert, text: t('無法存檔：已暫停自動儲存'), tone: 'danger' };
      case 'draft':
        return { icon: History, text: t('已還原未上傳的修改：等待你決定'), tone: 'warning' };
    }
  });

  /**
   * 給螢幕閱讀器朗讀的文字：只有提醒（琥珀）與需要處理（紅）的狀態才朗讀；
   * 已儲存、儲存中是常態，每次存檔都唸會很吵。重試的倒數秒數不唸（每秒變一次）。
   */
  const announce = $derived(view.tone === 'warning' || view.tone === 'danger' ? (view.spoken ?? view.text) : '');

  function formatTime(date: Date): string {
    return date.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
</script>

<span class="sr-only" role="status" aria-live="polite">{announce}</span>
<span class="status {view.tone}">
  {#key view.icon}
    {@const Icon = view.icon}
    <Icon size={14} strokeWidth={2} aria-hidden="true" class={view.spin ? 'spin' : ''} />
  {/key}
  <span>{view.text}</span>
</span>

<style>
  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .quiet {
    color: var(--text-muted);
  }

  .active {
    color: var(--text-normal);
  }

  .warning {
    color: var(--status-warning);
  }

  .danger {
    color: var(--status-danger);
  }

  .status :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .status :global(.spin) {
      animation: none;
    }
  }
</style>
