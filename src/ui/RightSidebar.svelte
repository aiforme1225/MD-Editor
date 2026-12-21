<!--
  右側欄（規格書 F-UI-9）：反向連結、大綱、屬性三個分頁。
  - 反向連結：「已連結的提及」依來源筆記分組，顯示那一行的文字；「未連結的提及」預設收合，
    展開時才讀取全文來找（只列出，不提供一鍵轉成連結，第 10 章）
  - 大綱：目前這篇的標題，依層級縮排，游標所在的段落反白；點擊跳過去
  - 屬性：frontmatter 的唯讀檢視（F-SYN-4、鐵則 S-7），要修改按「在原始碼中編輯」
  點提及：在這個分頁開啟那篇並跳到那一行；Ctrl＋點擊或中鍵在新分頁開啟。
  這個元件只顯示資料，不呼叫 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { ChevronRight, Info, Link2, ListTree } from '@lucide/svelte';
  import type { Properties } from '../editor/properties';
  import type { Mention, MentionGroup } from '../index/backlinks';
  import { segments } from '../index/search';
  import type { OutlineItem } from '../editor/outline';
  import { stripMd, type VaultFile } from '../vault/resolve';
  import type { RightTab } from './prefs';
  import { roving } from './roving';

  let {
    tab,
    ontab,
    backlinks,
    unlinkedOpen,
    ontoggleunlinked,
    onmention,
    outline,
    activeHeading,
    onheading,
    properties,
    oneditsource,
    noNote = false,
  }: {
    tab: RightTab;
    ontab: (tab: RightTab) => void;
    /** 反向連結的狀態：單檔模式沒有；索引還沒好時顯示進度 */
    backlinks:
      | { kind: 'single' }
      | { kind: 'loading'; progress: { done: number; total: number } | null }
      | { kind: 'ready'; linked: MentionGroup[]; unlinked: MentionGroup[] | null; indexing: boolean };
    unlinkedOpen: boolean;
    ontoggleunlinked: () => void;
    onmention: (file: VaultFile, mention: Mention, newTab: boolean) => void;
    outline: readonly OutlineItem[];
    activeHeading: number;
    onheading: (item: OutlineItem) => void;
    /** 目前這篇的屬性；沒有 frontmatter 時是 null */
    properties: Properties | null;
    oneditsource: () => void;
    /** 只開 vault、還沒開筆記（F-OPEN-10）：三個分頁都只顯示說明 */
    noNote?: boolean;
  } = $props();

  /** 屬性：tags、aliases 一律當成清單顯示；標籤前面補上 # */
  const isTagKey = (key: string) => /^tags?$/i.test(key);
  const isListKey = (key: string) => /^(tags?|aliases?)$/i.test(key);
  const chipText = (key: string, value: string) => (isTagKey(key) ? value.replace(/^#?/, '#') : value);

  const count = (groups: readonly MentionGroup[]) => groups.reduce((sum, group) => sum + group.mentions.length, 0);
  /** 大綱的縮排：以文件中最小的標題層級為第一層 */
  const minLevel = $derived(outline.reduce((min, item) => Math.min(min, item.level), 6));

  function clickMention(event: MouseEvent, file: VaultFile, mention: Mention) {
    onmention(file, mention, event.ctrlKey || event.metaKey);
  }

  function auxMention(event: MouseEvent, file: VaultFile, mention: Mention) {
    if (event.button !== 1) return;
    event.preventDefault();
    onmention(file, mention, true);
  }
</script>

<div class="pane">
  <div class="pane-header" role="tablist" aria-label={t('右側欄')} use:roving={{ selector: '[role=tab]' }}>
    <button
      type="button"
      class="tab"
      role="tab"
      aria-selected={tab === 'backlinks'}
      title={t('反向連結')}
      onclick={() => ontab('backlinks')}
    >
      <Link2 size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('反向連結')}</span>
    </button>
    <button type="button" class="tab" role="tab" aria-selected={tab === 'outline'} title={t('大綱')} onclick={() => ontab('outline')}>
      <ListTree size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('大綱')}</span>
    </button>
    <button type="button" class="tab" role="tab" aria-selected={tab === 'properties'} title={t('屬性')} onclick={() => ontab('properties')}>
      <Info size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('屬性')}</span>
    </button>
  </div>

  <div class="body" role="tabpanel">
    {#if noNote}
      <p class="empty">{t('開啟一篇筆記後，這裡會顯示它的反向連結、大綱與屬性。')}</p>
    {:else if tab === 'backlinks'}
      {#if backlinks.kind === 'single'}
        <p class="empty">{t('單檔模式：這篇筆記不在 Obsidian vault 裡，沒有反向連結。')}</p>
      {:else if backlinks.kind === 'loading'}
        <p class="empty">
          {t('正在建立 vault 索引')}{#if backlinks.progress}{t('（{0}/{1}）', backlinks.progress.done, backlinks.progress.total)}{/if}{t('，完成後顯示反向連結…')}
        </p>
      {:else}
        <h2 class="section">{t('已連結的提及')} <span class="count">{count(backlinks.linked)}</span></h2>
        {#if backlinks.linked.length === 0}
          <p class="empty">{t('沒有其他筆記連到這篇{0}。', backlinks.indexing ? t('（索引還在更新，可能還沒列完）') : '')}</p>
        {/if}
        {@render groups(backlinks.linked)}

        <button type="button" class="section toggle" aria-expanded={unlinkedOpen} onclick={ontoggleunlinked}>
          <span class="chevron" class:open={unlinkedOpen}><ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" /></span>
          {t('未連結的提及')}
          {#if unlinkedOpen && backlinks.unlinked}<span class="count">{count(backlinks.unlinked)}</span>{/if}
        </button>
        {#if unlinkedOpen}
          {#if backlinks.unlinked === null}
            <p class="empty">{t('正在搜尋…')}</p>
          {:else if backlinks.unlinked.length === 0}
            <p class="empty">{t('沒有其他筆記提到這篇的名稱或別名。')}</p>
          {:else}
            {@render groups(backlinks.unlinked)}
          {/if}
          <p class="note">{t('未連結的提及只列出，要變成連結請到那篇筆記自己加上 [[ ]]。')}</p>
        {/if}
      {/if}
    {:else if tab === 'properties'}
      {#if !properties}
        <p class="empty">{t('這篇筆記沒有屬性（frontmatter）。')}</p>
      {:else if properties.kind === 'raw'}
        <p class="empty">{t('屬性的寫法比較複雜，這裡只顯示原文：')}</p>
        <pre class="raw">{properties.text}</pre>
      {:else}
        <dl class="props">
          <!-- 用位置當識別：frontmatter 可能重複寫了同一個欄位（YAML 不建議，但 Obsidian 不會擋） -->
          {#each properties.items as item, index (index)}
            <dt>{item.key}</dt>
            <dd>
              {#if item.values.length === 0}
                <span class="muted">{t('（空白）')}</span>
              {:else if item.list || isListKey(item.key)}
                {#each item.values as value, index (index)}
                  <span class="chip" class:tag={isTagKey(item.key)}>{chipText(item.key, value)}</span>
                {/each}
              {:else}
                {item.values[0]}
              {/if}
            </dd>
          {/each}
        </dl>
      {/if}
      {#if properties}
        <button type="button" class="text-button" onclick={oneditsource}>{t('在原始碼中編輯')}</button>
        <p class="note">{t('屬性面板只能看，不會改寫 YAML；要修改請在原始碼模式直接編輯文字。')}</p>
      {/if}
    {:else if outline.length === 0}
      <p class="empty">{t('這篇筆記沒有標題。')}</p>
    {:else}
      <ul class="outline" aria-label={t('大綱')}>
        {#each outline as item, index (item.from)}
          <li>
            <button
              type="button"
              class:active={index === activeHeading}
              aria-current={index === activeHeading ? 'location' : undefined}
              style:padding-left="{8 + (item.level - minLevel) * 14}px"
              title={item.text}
              onclick={() => onheading(item)}
            >
              {item.text || t('（空白標題）')}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

{#snippet groups(list: readonly MentionGroup[])}
  {#each list as group (group.file.id)}
    <div class="group">
      <div class="from" title={group.file.path}>{stripMd(group.file.name)}</div>
      {#each group.mentions as mention (mention.line)}
        <button
          type="button"
          class="mention"
          title={t('開啟「{0}」並跳到這一行（Ctrl＋點擊在新分頁開啟）', stripMd(group.file.name))}
          onclick={(event) => clickMention(event, group.file, mention)}
          onauxclick={(event) => auxMention(event, group.file, mention)}
          onmousedown={(event) => event.button === 1 && event.preventDefault()}
        >
          <!-- 關鍵字反白（比照 Obsidian）：用文字節點組成，不使用 HTML 字串 -->
          {#if mention.context}{#each segments({ line: mention.line, text: mention.context, marks: mention.marks }) as part, index (index)}{#if part.mark}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}{:else}{t('第 {0} 行', mention.line + 1)}{/if}
        </button>
      {/each}
    </div>
  {/each}
{/snippet}

<style>
  .pane {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .pane-header {
    container-type: inline-size;
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 36px;
    padding: 4px 6px;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8125rem;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 150ms ease-out,
      color 150ms ease-out;
  }

  /* 英文、日文的分頁名稱較長：側欄窄的時候省略圖示，名稱才放得下 */
  @container (max-width: 330px) {
    .tab:is(:lang(en), :lang(ja)) {
      padding-inline: 6px;
    }

    .tab:is(:lang(en), :lang(ja)) :global(svg) {
      display: none;
    }
  }

  .tab:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .tab[aria-selected='true'] {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .body {
    flex: 1;
    overflow: auto;
    padding: 8px 6px 24px;
  }

  .section {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 0 2px;
    padding: 4px 8px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .toggle {
    width: 100%;
    margin-top: 12px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
  }

  .toggle:hover {
    background: var(--background-modifier-hover);
  }

  .chevron {
    display: inline-grid;
    place-items: center;
    color: var(--text-faint);
    transition: transform 150ms ease-out;
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .count {
    color: var(--text-muted);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }

  .group {
    margin: 2px 2px 10px;
  }

  .from {
    overflow: hidden;
    padding: 2px 8px;
    font-size: 0.875rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mention {
    display: -webkit-box;
    width: 100%;
    overflow: hidden;
    padding: 4px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8125rem;
    line-height: 1.45;
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }

  /* 反白的關鍵字：和全文搜尋的反白相同 */
  .mention mark {
    border-radius: 2px;
    background: var(--text-highlight-bg);
    color: var(--text-normal);
  }

  .mention:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .empty,
  .note {
    margin: 6px 8px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .note {
    font-size: 0.75rem;
  }

  .outline {
    margin: 0;
    padding: 0 2px;
    list-style: none;
  }

  .outline button {
    display: block;
    width: 100%;
    overflow: hidden;
    padding-top: 3px;
    padding-right: 8px;
    padding-bottom: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

  .outline button:hover {
    background: var(--background-modifier-hover);
  }

  /* 游標所在的段落：和檔案樹的目前筆記同一個反白 */
  .outline button.active {
    background: var(--text-selection);
  }

  .props {
    display: grid;
    grid-template-columns: minmax(4.5rem, max-content) 1fr;
    gap: 6px 12px;
    margin: 4px 8px 12px;
    font-size: 0.8125rem;
  }

  .props dt {
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .props dd {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .muted {
    color: var(--text-muted);
  }

  .chip {
    padding: 0 0.45em;
    border-radius: 1em;
    background: var(--background-modifier-hover);
  }

  .chip.tag {
    background: var(--tag-background);
    color: var(--text-accent);
  }

  .raw {
    margin: 4px 8px 12px;
    font-family: var(--font-monospace);
    font-size: 0.8125rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .text-button {
    margin: 0 8px;
    padding: 4px 12px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .text-button:hover {
    border-color: var(--text-faint);
  }

  @media (prefers-reduced-motion: reduce) {
    .tab,
    .chevron {
      transition: none;
    }
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .tab,
    .toggle,
    .outline button {
      min-height: 44px;
    }

    .mention {
      padding-top: 8px;
      padding-bottom: 8px;
    }
  }
</style>
