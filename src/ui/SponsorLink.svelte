<!--
  贊助按鈕（F-UI-17）：咖啡杯圖示＋「請我喝杯咖啡」，咖啡色底，和其他按鈕分得開。
  size：large＝首頁、使用說明頁；small＝編輯器的標題列（視窗較窄時只留咖啡杯）。手機的「更多」選單直接用選單項目的樣式（NoteEditor.svelte）。
-->
<script lang="ts">
  import { Coffee } from '@lucide/svelte';
  import { t } from '../i18n';
  import { sponsorUrl } from './sponsor';

  let { size = 'large' }: { size?: 'large' | 'small' } = $props();
</script>

<a
  class="sponsor {size}"
  href={sponsorUrl()}
  target="_blank"
  rel="noopener noreferrer"
  title={t('如果 MD-Editor 對你有幫助，歡迎請作者喝杯咖啡（在新分頁開啟贊助頁）')}
>
  <Coffee size={size === 'large' ? 18 : 16} strokeWidth={2} aria-hidden="true" /><span>{t('請我喝杯咖啡')}</span>
</a>

<style>
  .sponsor {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    border-radius: 1em;
    background: var(--sponsor-background);
    color: var(--sponsor-text);
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
  }

  .sponsor:hover {
    background: var(--sponsor-background-hover);
  }

  .sponsor:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  .large {
    min-height: 36px;
    padding: 4px 16px;
    font-size: 0.875rem;
  }

  .small {
    min-height: 28px;
    padding: 2px 12px;
    font-size: 0.8125rem;
  }

  /* 視窗較窄：標題列的空間留給筆記分頁，只留咖啡杯；文字仍給螢幕閱讀器唸（滑鼠提示有完整說明） */
  @media (max-width: 1100px) {
    .small {
      position: relative;
    }

    .small span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }

  /* 觸控裝置：放大到容易點的高度 */
  @media (pointer: coarse) {
    .large,
    .small {
      min-height: 44px;
    }
  }
</style>
