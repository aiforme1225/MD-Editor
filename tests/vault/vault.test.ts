import { describe, expect, it } from 'vitest';
import { type DriveClient, type FileMeta, FOLDER_MIME } from '../../src/drive/client';
import { checkFileName } from '../../src/vault/filename';
import {
  attachmentFolder,
  DEFAULT_SETTINGS,
  findConfigFolder,
  findVault,
  listVault,
  loadSettings,
  parseSettings,
  pastedImageName,
  planFolderIn,
  planNewNote,
  planNoteIn,
  safeAttachmentName,
  VaultLookupError,
  verifyNoteFolder,
} from '../../src/vault/vault';

/** 假的 Drive：只有資料夾與檔案的樹狀結構，記錄每次呼叫 */
function fakeDrive(items: (FileMeta & { content?: string })[]) {
  const calls: string[] = [];
  const drive = {
    async getMetadata(id: string) {
      calls.push(`get:${id}`);
      const item = items.find((i) => i.id === id);
      if (!item) throw new Error(`沒有 ${id}`);
      return item;
    },
    async listChildren(folderId: string, { name, foldersOnly = false }: { name?: string; foldersOnly?: boolean } = {}) {
      calls.push(`list:${folderId}${name ? `:${name}` : ''}`);
      return items.filter(
        (i) =>
          i.parents?.includes(folderId) &&
          (name === undefined || i.name === name) &&
          (!foldersOnly || i.mimeType === FOLDER_MIME),
      );
    },
    async download(id: string) {
      calls.push(`download:${id}`);
      return new TextEncoder().encode(items.find((i) => i.id === id)?.content ?? '');
    },
  };
  return { drive: drive as unknown as DriveClient, calls };
}

const folder = (id: string, name: string, parent?: string): FileMeta => ({
  id,
  name,
  mimeType: FOLDER_MIME,
  parents: parent ? [parent] : [],
});
const note = (id: string, name: string, parent: string, content?: string) => ({
  id,
  name,
  mimeType: 'text/markdown',
  parents: [parent],
  content,
});

const tree = [
  folder('root', '我的雲端硬碟'),
  folder('vault', '我的筆記', 'root'),
  folder('obs', '.obsidian', 'vault'),
  note('app', 'app.json', 'obs', '{"newLinkFormat":"relative","useMarkdownLinks":true,"newFileLocation":"folder","newFileFolderPath":"收件匣/"}'),
  folder('trash', '.trash', 'vault'),
  note('deleted', '舊筆記.md', 'trash'),
  folder('proj', '專案', 'vault'),
  folder('deep', '細節', 'proj'),
  note('n1', '首頁.md', 'vault'),
  note('n2', 'MD-Editor.md', 'proj'),
  note('n3', '規格.md', 'deep'),
  { id: 'gdoc', name: '文件', mimeType: 'application/vnd.google-apps.document', parents: ['proj'] },
  note('outside', '別的.md', 'root'),
];

describe('findVault（F-OPEN-5、F-OPEN-6）', () => {
  it('往上找到含 .obsidian 的資料夾，算出檔案在 vault 中的路徑', async () => {
    const { drive } = fakeDrive(tree);
    expect(await findVault(drive, await drive.getMetadata('n3'))).toEqual({
      id: 'vault',
      name: '我的筆記',
      filePath: '專案/細節/規格.md',
    });
  });

  it('不在任何 vault 裡：單檔模式', async () => {
    const { drive } = fakeDrive(tree);
    expect(await findVault(drive, await drive.getMetadata('outside'))).toBeNull();
  });

  it('手動指定的 vault（沒有 .obsidian，F-VAULT-4）：往上找到那個資料夾就算 vault 根目錄', async () => {
    const { drive } = fakeDrive(tree);
    const outside = await drive.getMetadata('outside');
    const parent = outside.parents?.[0] ?? '';
    const found = await findVault(drive, outside, new Set([parent]));
    expect(found?.id).toBe(parent);
    expect(found?.filePath).toBe(outside.name);
  });

  it('手動指定的 vault 底下還有真正的 vault：以比較近的那個為準', async () => {
    const { drive } = fakeDrive(tree);
    const root = (await drive.getMetadata('vault')).parents?.[0] ?? '';
    expect((await findVault(drive, await drive.getMetadata('n3'), new Set([root])))?.id).toBe('vault');
  });
});

describe('verifyNoteFolder（新筆記網址、Drive「新增」選單；第 5 批審查）', () => {
  it('vault 裡的一般資料夾：回傳在 vault 中的路徑', async () => {
    const { drive, calls } = fakeDrive(tree);
    expect(await verifyNoteFolder(drive, 'deep', { vaultId: 'vault' })).toEqual({
      ok: true,
      vault: { id: 'vault', name: '我的筆記', filePath: '專案/細節/新筆記.md' },
      folderPath: '專案/細節',
    });
    expect(calls.every((call) => /^(get|list):/.test(call))).toBe(true);
  });

  it('網址被改成 .obsidian、隱藏資料夾、別的 vault 或 vault 外面：都不能建立', async () => {
    const { drive } = fakeDrive([...tree, folder('v2', '另一個', 'root'), folder('obs2', '.obsidian', 'v2')]);
    expect(await verifyNoteFolder(drive, 'obs', { vaultId: 'vault' })).toMatchObject({ ok: false, reason: 'hidden' });
    expect(await verifyNoteFolder(drive, 'trash', { vaultId: 'vault' })).toMatchObject({ ok: false, reason: 'hidden' });
    expect(await verifyNoteFolder(drive, 'v2', { vaultId: 'vault' })).toMatchObject({ ok: false, reason: 'other-vault' });
    expect(await verifyNoteFolder(drive, 'root')).toMatchObject({ ok: false, reason: 'outside' });
  });

  it('資料夾或它的上層有同名資料夾（S-18）：不能建立', async () => {
    const { drive } = fakeDrive([...tree, folder('proj2', '專案', 'vault')]);
    const result = await verifyNoteFolder(drive, 'deep', { vaultId: 'vault' });
    expect(result).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(result.ok ? '' : result.message).toContain('「專案」');
  });
});

describe('loadSettings（3.2 節，唯讀）', () => {
  it('讀取 app.json', async () => {
    const { drive, calls } = fakeDrive(tree);
    expect(await loadSettings(drive, 'vault')).toEqual({
      newLinkFormat: 'relative',
      useMarkdownLinks: true,
      newFileLocation: 'folder',
      newFileFolderPath: '收件匣',
      attachmentFolderPath: '/',
    });
    // 只有讀取
    expect(calls.every((call) => /^(get|list|download):/.test(call))).toBe(true);
  });

  it('沒有設定檔或格式不對：用 Obsidian 的預設值', () => {
    expect(parseSettings(null)).toEqual({
      newLinkFormat: 'shortest',
      useMarkdownLinks: false,
      newFileLocation: 'root',
      newFileFolderPath: '',
      attachmentFolderPath: '/',
    });
    expect(parseSettings('壞掉的 JSON').newLinkFormat).toBe('shortest');
    expect(parseSettings('{"newLinkFormat":"奇怪"}').newLinkFormat).toBe('shortest');
  });
});

describe('listVault（S-24）', () => {
  it('列出 vault 之下的檔案與資料夾，略過 . 開頭的資料夾與 Google 文件', async () => {
    const { drive, calls } = fakeDrive(tree);
    const listing = await listVault(drive, 'vault');
    expect(listing.files.map((f) => f.path)).toEqual(['首頁.md', '專案/MD-Editor.md', '專案/細節/規格.md'].sort((a, b) => a.localeCompare(b)));
    expect([...listing.folders.entries()]).toEqual(
      expect.arrayContaining([
        ['', 'vault'],
        ['專案', 'proj'],
        ['專案/細節', 'deep'],
      ]),
    );
    // 不碰 vault 以外與隱藏資料夾
    expect(calls.some((c) => c.includes('root') || c.includes('trash') || c.includes('obs'))).toBe(false);
  });
});

describe('planNewNote（F-LINK-3、S-17～S-20）', () => {
  const listing = {
    files: [
      { id: 'n1', path: '首頁.md', name: '首頁.md', parentId: 'vault', mimeType: 'text/markdown' },
      { id: 'n2', path: '專案/Note.md', name: 'Note.md', parentId: 'proj', mimeType: 'text/markdown' },
    ],
    folders: new Map([
      ['', 'vault'],
      ['專案', 'proj'],
      ['收件匣', 'inbox'],
    ]),
  };

  it('預設放在 vault 根目錄', () => {
    expect(planNewNote('新想法', '專案/MD-Editor.md', DEFAULT_SETTINGS, listing)).toEqual({
      ok: true,
      name: '新想法.md',
      folderPath: '',
      folderId: 'vault',
    });
  });

  it('newFileLocation：current 與 folder', () => {
    expect(planNewNote('新想法', '專案/MD-Editor.md', { ...DEFAULT_SETTINGS, newFileLocation: 'current' }, listing)).toMatchObject({ folderId: 'proj' });
    const folder = { ...DEFAULT_SETTINGS, newFileLocation: 'folder' as const, newFileFolderPath: '收件匣' };
    expect(planNewNote('新想法', '首頁.md', folder, listing)).toMatchObject({ folderId: 'inbox' });
    // 設定的資料夾不存在：放根目錄
    expect(planNewNote('新想法', '首頁.md', { ...folder, newFileFolderPath: '不存在' }, listing)).toMatchObject({ folderId: 'vault' });
  });

  it('連結有資料夾：放在那個資料夾；資料夾不存在時不建立', () => {
    expect(planNewNote('專案/計畫', '首頁.md', DEFAULT_SETTINGS, listing)).toMatchObject({ ok: true, folderId: 'proj', name: '計畫.md' });
    expect(planNewNote('沒有/計畫', '首頁.md', DEFAULT_SETTINGS, listing)).toMatchObject({ ok: false });
  });

  it('同一個資料夾已有只差大小寫的檔名：不建立（S-19）', () => {
    const plan = planNewNote('專案/note', '首頁.md', DEFAULT_SETTINGS, listing);
    expect(plan.ok).toBe(false);
  });

  it('檔名有不允許的字元：不建立（S-17）', () => {
    expect(planNewNote('問題?', '首頁.md', DEFAULT_SETTINGS, listing)).toMatchObject({ ok: false });
  });

  it('連結寫了 .md 不會變成 .md.md', () => {
    expect(planNewNote('新想法.md', '首頁.md', DEFAULT_SETTINGS, listing)).toMatchObject({ name: '新想法.md' });
  });
});

describe('檔案樹的新增筆記、新增資料夾（F-UI-2、S-1、S-17～S-20）', () => {
  const listing = {
    files: [{ id: 'a', path: '專案/會議.md', name: '會議.md', parentId: 'sub', mimeType: 'text/markdown' }],
    folders: new Map([
      ['', 'root'],
      ['專案', 'sub'],
      ['專案/子資料夾', 'deep'],
      ['.obsidian', 'obs'],
    ]),
  };

  it('新筆記：自動加 .md、放在指定的資料夾（包含根目錄）', () => {
    expect(planNoteIn('專案', '想法', listing)).toEqual({ ok: true, name: '想法.md', folderPath: '專案', folderId: 'sub' });
    expect(planNoteIn('', '想法.md', listing)).toEqual({ ok: true, name: '想法.md', folderPath: '', folderId: 'root' });
  });

  it('新筆記：同名、禁止字元、空白、隱藏資料夾都不建立', () => {
    expect(planNoteIn('專案', '會議', listing).ok).toBe(false);
    expect(planNoteIn('專案', 'a:b', listing).ok).toBe(false);
    expect(planNoteIn('專案', '  ', listing).ok).toBe(false);
    expect(planNoteIn('.obsidian', '筆記', listing).ok).toBe(false);
  });

  it('新資料夾：同一層的資料夾或檔案同名都不行；不能在隱藏資料夾裡建立', () => {
    expect(planFolderIn('專案', '新資料夾', listing)).toEqual({ ok: true, name: '新資料夾', folderPath: '專案/新資料夾', folderId: 'sub' });
    expect(planFolderIn('專案', '子資料夾', listing).ok).toBe(false);
    expect(planFolderIn('專案', '會議.md', listing).ok).toBe(false);
    expect(planFolderIn('', '專案', listing).ok).toBe(false);
    expect(planFolderIn('', '.隱藏', listing).ok).toBe(false);
    expect(planFolderIn('.obsidian', 'x', listing).ok).toBe(false);
    // 不同層的同名資料夾沒關係
    expect(planFolderIn('', '子資料夾', listing).ok).toBe(true);
  });
});

describe('附件（F-ATT-6）', () => {
  it('附件資料夾：/ 根目錄、./ 筆記同資料夾、./子資料夾、指定資料夾', () => {
    expect(attachmentFolder('/', '專案/筆記.md')).toBe('');
    expect(attachmentFolder('', '專案/筆記.md')).toBe('');
    expect(attachmentFolder('./', '專案/筆記.md')).toBe('專案');
    expect(attachmentFolder('./', '筆記.md')).toBe('');
    expect(attachmentFolder('./附件', '專案/筆記.md')).toBe('專案/附件');
    expect(attachmentFolder('附件/圖片/', '專案/筆記.md')).toBe('附件/圖片');
  });

  it('讀取 Obsidian 設定的 attachmentFolderPath，沒有時是根目錄', () => {
    expect(parseSettings('{"attachmentFolderPath":"./attachments"}').attachmentFolderPath).toBe('./attachments');
    expect(parseSettings('{}').attachmentFolderPath).toBe('/');
  });

  it('貼上的圖片檔名比照 Obsidian', () => {
    expect(pastedImageName(new Date(2026, 9, 22, 9, 5, 7), 'png')).toBe('Pasted image 20261022090507.png');
  });
});

describe('第 2 批審查的修正', () => {
  it('往上找 vault 時查詢失敗：丟出 VaultLookupError，不當成單檔模式', async () => {
    // 「專案」的上一層查不到（例如沒有權限）
    const broken = tree.filter((item) => item.id !== 'vault');
    const { drive } = fakeDrive(broken);
    await expect(findVault(drive, await drive.getMetadata('n3'))).rejects.toMatchObject({ name: 'VaultLookupError', insideObsidian: false });
  });

  it('已經走過 .obsidian 才查詢失敗：標示在 .obsidian 裡（要唯讀，S-1）', async () => {
    const plugin = note('plugin', '外掛說明.md', 'obs');
    const { drive } = fakeDrive([...tree.filter((item) => item.id !== 'vault'), plugin]);
    const error = await findVault(drive, plugin).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(VaultLookupError);
    expect((error as VaultLookupError).insideObsidian).toBe(true);
  });

  it('拖曳附件的檔名：Windows 保留名稱加「_」，太長時截短主檔名、保留副檔名（S-17）', () => {
    expect(safeAttachmentName('CON.png')).toBe('CON_.png');
    expect(safeAttachmentName('nul')).toBe('nul_');
    const long = safeAttachmentName(`${'很長的檔名'.repeat(40)}.pdf`);
    expect(long.endsWith('.pdf')).toBe(true);
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(247);
    for (const name of ['CON.png', 'a:b?.png', '...隱藏.png', `${'字'.repeat(200)}.png`]) {
      expect(checkFileName(safeAttachmentName(name)), name).toBeNull();
    }
  });

  it('同一層有同名資料夾：記下來，不能在那裡（或底下）建立筆記與資料夾', async () => {
    const { drive } = fakeDrive([...tree, folder('proj2', '專案', 'vault'), note('n4', '另一份.md', 'proj2')]);
    const listing = await listVault(drive, 'vault');
    expect(listing.duplicateFolders).toEqual(['專案']);
    expect(listing.folders.get('專案')).toBe('proj');
    expect(listing.files.map((f) => f.path)).toContain('專案/另一份.md');
    expect(planNoteIn('專案', '新筆記', listing)).toMatchObject({ ok: false });
    expect(planNoteIn('專案/細節', '新筆記', listing)).toMatchObject({ ok: false });
    expect(planFolderIn('專案', '新資料夾', listing)).toMatchObject({ ok: false });
    expect(planNoteIn('', '新筆記', listing)).toMatchObject({ ok: true });
  });

  it('連結裡的資料夾不分大小寫、NFC／NFD 都找得到', () => {
    const listing = { files: [], folders: new Map([['', 'v'], ['Project', 'p'], ['專案', 'z']]) };
    expect(planNewNote('project/新筆記', '', DEFAULT_SETTINGS, listing)).toMatchObject({ ok: true, folderPath: 'Project', folderId: 'p' });
    expect(planNewNote('專案'.normalize('NFD') + '/新筆記', '', DEFAULT_SETTINGS, listing)).toMatchObject({ ok: true, folderId: 'z' });
  });

  it('.obsidian 資料夾只查一次：讀設定、日記範本設定、書籤共用', async () => {
    const { drive, calls } = fakeDrive(tree);
    await loadSettings(drive, 'vault');
    await loadSettings(drive, 'vault');
    expect(await findConfigFolder(drive, 'vault')).toBe('obs');
    expect(calls.filter((call) => call === 'list:vault:.obsidian')).toHaveLength(1);
  });
});
