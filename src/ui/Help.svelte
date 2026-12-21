<!--
  使用說明頁（/help，2026-11-02 使用者要求）：顯示目前語言的說明書（中文是 repo 根目錄的 `使用說明書.md`，其他在 `docs/<語言>/user-guide.md`）。
  - 不用登入就能看（朋友第一次使用前就要讀「第一次使用」），App.svelte 不會因為這個網址轉址登入
  - 說明書只維護一份：建置時用 `?raw` 打包，解析見 help-doc.ts；這裡用 Svelte 逐一建立元素，不經過 innerHTML
  - 寬螢幕：左邊是固定的章節目錄（說明書開頭的目錄清單藏起來）；窄螢幕：照說明書原本的目錄
  - 站內錨點（#3-第一次使用）在頁內捲動並換掉網址的 hash（不新增瀏覽紀錄，免得觸發 App 的 popstate）；站外連結另開分頁
  不碰 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { ArrowLeft, ArrowUp, Info, Lightbulb, OctagonAlert, TriangleAlert } from '@lucide/svelte';
  import { onMount, type Component } from 'svelte';
  import { type Block, CALLOUT_LABELS, type CalloutKind, type Inline, parseHelpDoc } from './help-doc';
  import LanguageSelect from './LanguageSelect.svelte';
  import SponsorLink from './SponsorLink.svelte';

  /** manual：目前語言的說明書（Markdown 原文，help-manual.ts 載入） */
  let { navigate, manual }: { navigate: (url: string) => void; manual: string } = $props();

  // 說明書在這個頁面存在期間不會變（換語言會重新載入頁面），只解析一次
  // svelte-ignore state_referenced_locally
  const doc = parseHelpDoc(manual);
  /** 側邊目錄目前所在的章（捲動時更新） */
  let current = $state(doc.chapters[0]?.id ?? '');
  /** 捲到下面時才顯示「回到頂端」 */
  let scrolled = $state(false);

  const CALLOUT_ICONS: Record<CalloutKind, Component> = {
    note: Info,
    tip: Lightbulb,
    important: Info,
    warning: TriangleAlert,
    caution: OctagonAlert,
  };

  /**
   * 找出錨點對應的標題。各語言的標題文字不同，但編號相同：找不到完整的錨點時改用開頭的編號
   * （例如 App 內的連結 `/help#3`，或在英文介面打開 `/help#3-第一次使用`）。
   */
  function findHeading(id: string): HTMLElement | null {
    const exact = document.getElementById(id);
    if (exact) return exact;
    const number = /^\d+/.exec(id)?.[0];
    const heading = number && doc.blocks.find((block) => block.t === 'heading' && block.id.startsWith(`${number}-`));
    return heading && heading.t === 'heading' ? document.getElementById(heading.id) : null;
  }

  function scrollToId(id: string, smooth = true) {
    const target = findHeading(id);
    if (!target) return;
    target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    history.replaceState(history.state, '', `/help#${encodeURIComponent(target.id)}`);
  }

  /** 站內錨點：頁內捲動；其他連結交給瀏覽器（站外連結已設 target=_blank） */
  function onAnchor(event: MouseEvent, href: string) {
    if (!href.startsWith('#') || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    scrollToId(decodeURIComponent(href.slice(1)));
  }

  function goHome(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate('/');
  }

  onMount(() => {
    const previousTitle = document.title;
    document.title = t('使用說明 - MD-Editor');
    // 從帶錨點的網址進來（例如 /help#3-第一次使用）：直接跳到那一節
    if (location.hash) scrollToId(decodeURIComponent(location.hash.slice(1)), false);

    // 側邊目錄標出目前所在的章：最後一個捲過畫面上緣的章標題
    const headings = doc.chapters.map((chapter) => document.getElementById(chapter.id)).filter((el) => el !== null);
    const onScroll = () => {
      scrolled = window.scrollY > 600;
      let active = doc.chapters[0]?.id ?? '';
      for (const heading of headings) if (heading.getBoundingClientRect().top < 120) active = heading.id;
      current = active;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.title = previousTitle;
    };
  });
</script>

{#snippet inlines(nodes: Inline[])}
  {#each nodes as node, index (index)}
    {#if node.t === 'text'}{node.v}{:else if node.t === 'code'}<code>{node.v}</code>{:else if node.t === 'strong'}<strong
        >{@render inlines(node.c)}</strong
      >{:else if node.t === 'em'}<em>{@render inlines(node.c)}</em>{:else if node.t === 'del'}<del
        >{@render inlines(node.c)}</del
      >{:else if node.t === 'link' && node.external}<a href={node.href} target="_blank" rel="noopener noreferrer"
        >{@render inlines(node.c)}</a
      >{:else if node.t === 'link'}<a href={node.href} onclick={(event) => onAnchor(event, node.href)}>{@render inlines(node.c)}</a>{/if}
  {/each}
{/snippet}

{#snippet blocks(list: Block[])}
  {#each list as block, index (index)}
    {#if block.t === 'heading'}
      <svelte:element this={`h${Math.min(block.level, 4)}`} id={block.id} class={block.toc ? 'toc' : undefined}>{@render inlines(block.c)}</svelte:element>
    {:else if block.t === 'p'}
      <p>{@render inlines(block.c)}</p>
    {:else if block.t === 'list'}
      {#if block.ordered}
        <ol start={block.start} class:toc={block.toc}>
          {#each block.items as item, i (i)}<li>{@render blocks(item)}</li>{/each}
        </ol>
      {:else}
        <ul class:toc={block.toc}>
          {#each block.items as item, i (i)}<li>{@render blocks(item)}</li>{/each}
        </ul>
      {/if}
    {:else if block.t === 'quote'}
      {#if block.callout}
        {@const Icon = CALLOUT_ICONS[block.callout]}
        <aside class="callout {block.callout}">
          <p class="callout-title"><Icon size={16} strokeWidth={2} aria-hidden="true" />{CALLOUT_LABELS[block.callout]}</p>
          {@render blocks(block.c)}
        </aside>
      {:else}
        <blockquote>{@render blocks(block.c)}</blockquote>
      {/if}
    {:else if block.t === 'code'}
      <pre><code>{block.text}</code></pre>
    {:else if block.t === 'hr'}
      <hr />
    {:else if block.t === 'table'}
      <!-- 窄螢幕時表格在框內左右捲動，不撐開整頁 -->
      <div class="table-wrap" role="region" aria-label={t('表格')} tabindex="-1">
        <table>
          <thead>
            <tr>{#each block.head as cell, i (i)}<th>{@render inlines(cell)}</th>{/each}</tr>
          </thead>
          <tbody>
            {#each block.rows as row, r (r)}
              <tr>{#each row as cell, i (i)}<td>{@render inlines(cell)}</td>{/each}</tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/each}
{/snippet}

<div class="help">
  <header class="bar">
    <a class="home" href="/" onclick={goHome} aria-label={t('回首頁')}>
      <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span class="wide">{t('回首頁')}</span>
    </a>
    <span class="bar-title"><img src="/icons/icon.svg" alt="" width="20" height="20" /><span class="wide">{t('使用說明')}</span></span>
    <span class="bar-end">
      <LanguageSelect />
      <SponsorLink />
    </span>
  </header>

  <div class="layout">
    <nav class="side" aria-label={t('章節')}>
      <p class="side-title">{t('目錄')}</p>
      <ol>
        {#each doc.chapters as chapter (chapter.id)}
          <li>
            <a
              href={`#${chapter.id}`}
              class:current={current === chapter.id}
              aria-current={current === chapter.id ? 'location' : undefined}
              onclick={(event) => onAnchor(event, `#${chapter.id}`)}>{chapter.text}</a
            >
          </li>
        {/each}
      </ol>
    </nav>

    <article class="doc">
      {@render blocks(doc.blocks)}
    </article>
  </div>

  {#if scrolled}
    <button type="button" class="to-top" aria-label={t('回到頂端')} onclick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
      <ArrowUp size={18} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
</div>

<style>
  .help {
    min-height: 100%;
    background: var(--background-primary);
  }

  /* 上方固定的細條：回首頁＋頁名 */
  .bar {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 0 16px;
    padding-top: env(safe-area-inset-top);
    border-bottom: 1px solid var(--background-modifier-border);
    background: var(--background-primary);
  }

  /* 右側：介面語言、贊助（手機上左側只留圖示，這兩個按鈕才放得進同一列） */
  .bar-end {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .home {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 4px 10px 4px 6px;
    border-radius: 6px;
    color: var(--text-normal);
    font-size: 0.875rem;
    text-decoration: none;
  }

  .home:hover {
    background: var(--background-modifier-hover);
  }

  .bar-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--text-muted);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-content: center;
    gap: 48px;
    padding: 24px 16px 96px;
  }

  /* 側邊目錄：只在寬螢幕顯示 */
  .side {
    display: none;
  }

  .home,
  .bar-title {
    white-space: nowrap;
  }

  @media (max-width: 639px) {
    .bar {
      gap: 4px;
      padding-inline: 8px;
    }

    .wide {
      display: none;
    }
  }

  @media (min-width: 1024px) {
    .layout {
      grid-template-columns: 15rem minmax(0, 46rem);
    }

    .side {
      position: sticky;
      top: 72px;
      display: block;
      align-self: start;
      max-height: calc(100vh - 96px);
      overflow-y: auto;
    }

    /* 有側邊目錄時，說明書開頭的目錄清單就不重複顯示 */
    .doc :global(.toc) {
      display: none;
    }
  }

  .side-title {
    margin: 0 0 8px 10px;
    color: var(--text-faint);
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.04em;
  }

  .side ol {
    display: grid;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .side a {
    display: block;
    padding: 5px 10px;
    border-left: 2px solid transparent;
    border-radius: 0 4px 4px 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.45;
    text-decoration: none;
  }

  .side a:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .side a.current {
    border-left-color: var(--interactive-accent);
    color: var(--text-accent);
    font-weight: 600;
  }

  /* 說明書本文：閱讀用的行寬與行距 */
  .doc {
    min-width: 0;
    max-width: 46rem;
    width: 100%;
    margin: 0 auto;
    color: var(--text-normal);
    line-height: 1.75;
  }

  .doc :global(h1) {
    margin: 0 0 0.5rem;
    font-size: 1.75rem;
    line-height: 1.3;
  }

  .doc :global(h2) {
    margin: 2.75rem 0 0.75rem;
    padding-bottom: 0.375rem;
    border-bottom: 1px solid var(--background-modifier-border);
    font-size: 1.375rem;
    line-height: 1.35;
    scroll-margin-top: 64px;
  }

  .doc :global(h3) {
    margin: 2rem 0 0.5rem;
    font-size: 1.125rem;
    line-height: 1.4;
    scroll-margin-top: 64px;
  }

  .doc :global(h4) {
    margin: 1.5rem 0 0.5rem;
    font-size: 1rem;
    scroll-margin-top: 64px;
  }

  .doc :global(p) {
    margin: 0.75rem 0;
  }

  .doc :global(ul),
  .doc :global(ol) {
    margin: 0.75rem 0;
    padding-left: 1.5rem;
  }

  .doc :global(li) {
    margin: 0.25rem 0;
  }

  /* 清單項目裡的段落不額外留白（緊湊清單） */
  .doc :global(li > p) {
    margin: 0;
  }

  .doc :global(a) {
    color: var(--text-accent);
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 2px;
    overflow-wrap: anywhere;
  }

  .doc :global(code) {
    padding: 0.1em 0.35em;
    border-radius: 4px;
    background: var(--background-secondary);
    font-family: var(--font-monospace);
    font-size: 0.875em;
    overflow-wrap: anywhere;
  }

  .doc :global(pre) {
    margin: 1rem 0;
    padding: 12px 14px;
    overflow-x: auto;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-secondary);
    line-height: 1.4;
  }

  .doc :global(pre code) {
    padding: 0;
    background: none;
    font-size: 0.8125rem;
    overflow-wrap: normal;
    white-space: pre;
  }

  .doc :global(hr) {
    margin: 2rem 0;
    border: 0;
    border-top: 1px solid var(--background-modifier-border);
  }

  .doc :global(blockquote) {
    margin: 1rem 0;
    padding: 0 0 0 14px;
    /* DESIGN.md：引用用 2px 灰線 */
    border-left: 2px solid var(--background-modifier-border);
    color: var(--text-muted);
  }

  .table-wrap {
    margin: 1rem 0;
    overflow-x: auto;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
  }

  .doc :global(table) {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    line-height: 1.6;
  }

  .doc :global(th),
  .doc :global(td) {
    padding: 8px 12px;
    border-bottom: 1px solid var(--background-modifier-border);
    text-align: left;
    vertical-align: top;
  }

  .doc :global(th) {
    background: var(--background-secondary);
    font-weight: 600;
    white-space: nowrap;
  }

  .doc :global(tbody tr:last-child td) {
    border-bottom: 0;
  }

  /* 提示框：沿用 Obsidian callout 的配色變數；DESIGN.md：整塊淡色底＋4px 圓角，不用彩色左框 */
  .callout {
    --callout: var(--callout-blue);
    --callout-bg: var(--callout-blue-bg);
    margin: 1rem 0;
    padding: 10px 14px;
    border-radius: 4px;
    background: var(--callout-bg);
  }

  .callout.tip {
    --callout: var(--callout-cyan);
    --callout-bg: var(--callout-cyan-bg);
  }

  .callout.important {
    --callout: var(--callout-purple);
    --callout-bg: var(--callout-purple-bg);
  }

  .callout.warning {
    --callout: var(--callout-orange);
    --callout-bg: var(--callout-orange-bg);
  }

  .callout.caution {
    --callout: var(--callout-red);
    --callout-bg: var(--callout-red-bg);
  }

  .callout :global(p) {
    margin: 0.25rem 0;
  }

  .callout .callout-title {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--callout);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .to-top {
    position: fixed;
    right: max(16px, env(safe-area-inset-right));
    bottom: max(16px, env(safe-area-inset-bottom));
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 50%;
    background: var(--background-primary);
    color: var(--text-muted);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.12);
    cursor: pointer;
  }

  .to-top:hover {
    color: var(--text-normal);
  }
</style>
