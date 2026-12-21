<!--
  從 Google Drive「新增」選單 → MD-Editor 進來（規格書 F-OPEN-8）：在那個資料夾建立一篇新筆記。
  1. 確認資料夾在 Obsidian vault 裡（往上找 .obsidian，只讀，鐵則 S-24）
  2. 輸入新筆記的名稱，檢查檔名規則與同名（S-17～S-20），不在 .obsidian 或隱藏資料夾裡建立（S-1）
  3. 開啟新筆記的頁面：和點擊未建立的筆記連結一樣，開始輸入內容才在 Drive 建立檔案（F-LINK-3，不打字不會留下空白檔案）
-->
<script lang="ts">
  import { t } from '../i18n';
  import { FilePlus } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import type { Session } from '../auth/google';
  import { DriveClient, FOLDER_MIME } from '../drive/client';
  import type { VaultFile } from '../vault/resolve';
  import { planNoteIn, type VaultInfo, verifyNoteFolder } from '../vault/vault';
  import { newNoteUrl, type VaultHint } from './routes';

  let {
    folderId,
    userId,
    session,
    navigate,
  }: {
    folderId: string;
    userId: string | null;
    session: Session;
    navigate: (url: string, hint?: VaultHint | null) => void;
  } = $props();

  const drive = new DriveClient(() => session.token);
  let phase = $state<'checking' | 'ready' | 'outside' | 'hidden' | 'duplicate' | 'error'>('checking');
  /** 不能建立時的原因（同名資料夾等） */
  let blockedMessage = $state('');
  let vault = $state.raw<VaultInfo | null>(null);
  let folderPath = $state('');
  let folderName = $state('');
  let name = $state('');
  let problem = $state('');
  let busy = $state(false);
  let input = $state<HTMLInputElement | null>(null);

  onMount(async () => {
    try {
      const folder = await drive.getMetadata(folderId);
      folderName = folder.name;
      // 在 vault 裡、不是 .obsidian 或隱藏資料夾（鐵則 S-1、S-2）、沒有同名資料夾（S-18）；開新筆記頁面後存檔前還會再確認一次
      const place = await verifyNoteFolder(drive, folderId);
      if (!place.ok) {
        phase = place.reason === 'hidden' ? 'hidden' : place.reason === 'duplicate' ? 'duplicate' : 'outside';
        blockedMessage = place.message;
        return;
      }
      vault = place.vault;
      folderPath = place.folderPath;
      phase = 'ready';
      queueMicrotask(() => input?.focus());
    } catch {
      phase = 'error';
    }
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const info = vault;
    if (!info || busy) return;
    busy = true;
    problem = '';
    try {
      // 再向 Drive 確認這個資料夾裡有沒有同名的檔案（唯讀）
      const children = await drive.listChildren(folderId);
      const files: VaultFile[] = children
        .filter((item) => item.mimeType !== FOLDER_MIME)
        .map((item) => ({ id: item.id, name: item.name, path: folderPath ? `${folderPath}/${item.name}` : item.name, parentId: folderId, mimeType: item.mimeType }));
      const plan = planNoteIn(folderPath, name, { files, folders: new Map([[folderPath, folderId]]) });
      if (!plan.ok) {
        problem = plan.message;
        return;
      }
      navigate(newNoteUrl({ vaultId: info.id, name: plan.name, folderId: plan.folderId, folderPath: plan.folderPath }, userId), {
        vaultId: info.id,
        vaultName: info.name,
        filePath: plan.folderPath ? `${plan.folderPath}/${plan.name}` : plan.name,
      });
    } catch {
      problem = t('無法讀取這個資料夾，請重新整理再試');
    } finally {
      busy = false;
    }
  }
</script>

<main>
  <h1>{t('MD-Editor 新筆記')}</h1>
  {#if phase === 'checking'}
    <p class="muted">{t('正在確認資料夾…')}</p>
  {:else if phase === 'outside'}
    <p role="alert">{t('「{0}」不在 Obsidian vault 裡（往上找不到 .obsidian 資料夾）。MD-Editor 只在 vault 裡建立新筆記。', folderName)}</p>
  {:else if phase === 'hidden'}
    <p role="alert">{t('「{0}」是 Obsidian 設定資料夾（.obsidian）或隱藏資料夾，為了不影響 Obsidian，不在這裡建立筆記。', folderName)}</p>
  {:else if phase === 'duplicate'}
    <p role="alert">{t('{0}。', blockedMessage)}</p>
  {:else if phase === 'error'}
    <p role="alert">{t('無法讀取這個資料夾，可能沒有權限，或網路中斷。請重新整理再試。')}</p>
  {:else if vault}
    <p class="muted">{t('位置：{0}{1}', vault.name, folderPath ? ` / ${folderPath}` : '')}</p>
    <form onsubmit={submit}>
      <label for="note-name">{t('新筆記的名稱')}</label>
      <div class="row">
        <input id="note-name" bind:this={input} bind:value={name} placeholder={t('例如：會議記錄')} aria-invalid={problem !== ''} autocomplete="off" />
        <button type="submit" disabled={busy || name.trim() === ''}>
          <FilePlus size={16} strokeWidth={1.75} aria-hidden="true" />{t('建立')}
        </button>
      </div>
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
      <p class="muted">{t('按「建立」後會打開這篇新筆記；開始輸入內容才會在 Drive 建立檔案，沒打字就關掉不會留下空白檔案。')}</p>
    </form>
  {/if}
</main>

<style>
  main {
    max-width: 36rem;
    margin: 12vh auto 0;
    padding: 0 16px;
  }

  h1 {
    margin: 0 0 12px;
    font-size: 1.25rem;
  }

  .muted {
    color: var(--text-muted);
    font-size: 0.875rem;
    line-height: 1.6;
  }

  label {
    display: block;
    margin: 16px 0 6px;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .row {
    display: flex;
    gap: 8px;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 6px 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
  }

  input:focus {
    outline: none;
    border-color: var(--interactive-accent);
  }

  input[aria-invalid='true'] {
    border-color: var(--status-danger);
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border: 0;
    border-radius: 4px;
    background: var(--interactive-accent);
    color: var(--text-on-accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  button:hover:not(:disabled) {
    background: var(--interactive-accent-hover);
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .problem {
    margin: 8px 0 0;
    color: var(--status-danger);
    font-size: 0.875rem;
  }
</style>
