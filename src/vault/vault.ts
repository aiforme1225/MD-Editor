/**
 * Vault 判定與載入（規格書 F-OPEN-5、F-OPEN-6、3.2 節、F-VAULT-1/2）。
 *
 * - 判定：從檔案往上一層層找父資料夾，含 `.obsidian` 子資料夾的就是 vault 根目錄；找不到就是單檔模式
 * - 設定：只讀取 `.obsidian/app.json`，永遠不寫入 `.obsidian/`（鐵則 S-1），缺少的欄位用 Obsidian 的預設值
 * - 檔案清單：只列出 vault 根目錄之下（鐵則 S-24），略過 `.` 開頭的資料夾（`.obsidian`、`.trash` 等）
 * 全部都是唯讀操作（鐵則 S-5）。
 */
import { t } from '../i18n';
import { type DriveClient, type FileMeta, FOLDER_MIME } from '../drive/client';
import {
  checkFileName,
  describeProblem,
  findDuplicate,
  FORBIDDEN,
  isMarkdownName,
  isReservedName,
  MAX_NAME_BYTES,
  nameKey,
  normalizeName,
} from './filename';
import { baseName, folderOf, type LinkSettings, stripMd, type VaultFile } from './resolve';

/** 往上找 vault 根目錄的最多層數 */
const MAX_DEPTH = 30;
/** 同時列出的資料夾數（規格書 6.5） */
const CONCURRENCY = 8;

export interface ObsidianSettings extends LinkSettings {
  /** 新筆記的位置：root＝vault 根目錄，current＝目前檔案所在資料夾，folder＝newFileFolderPath */
  newFileLocation: 'root' | 'current' | 'folder';
  newFileFolderPath: string;
  /** 貼上圖片時存放的資料夾（Obsidian 的 attachmentFolderPath）：`/` 根目錄、`./` 筆記同資料夾、`./子資料夾`、其他＝指定資料夾 */
  attachmentFolderPath: string;
}

export const DEFAULT_SETTINGS: ObsidianSettings = {
  newLinkFormat: 'shortest',
  useMarkdownLinks: false,
  newFileLocation: 'root',
  newFileFolderPath: '',
  attachmentFolderPath: '/',
};

/** 解析 `.obsidian/app.json`；格式不對或欄位缺少時用預設值 */
export function parseSettings(json: string | null): ObsidianSettings {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = json ? JSON.parse(json) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    // 設定檔壞掉：全部用預設值
  }
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  return {
    newLinkFormat: pick(data.newLinkFormat, ['shortest', 'relative', 'absolute'], DEFAULT_SETTINGS.newLinkFormat),
    useMarkdownLinks: data.useMarkdownLinks === true,
    newFileLocation: pick(data.newFileLocation, ['root', 'current', 'folder'], DEFAULT_SETTINGS.newFileLocation),
    newFileFolderPath: typeof data.newFileFolderPath === 'string' ? data.newFileFolderPath.replace(/^\/+|\/+$/g, '') : '',
    attachmentFolderPath: typeof data.attachmentFolderPath === 'string' ? data.attachmentFolderPath : DEFAULT_SETTINGS.attachmentFolderPath,
  };
}

export interface VaultInfo {
  id: string;
  name: string;
  /** 開啟的檔案在 vault 中的路徑 */
  filePath: string;
}

/**
 * 往上找 vault 時查詢失敗（網路、沒有權限）。insideObsidian：已經走過的上層資料夾有 `.obsidian`，
 * 這個檔案就在 Obsidian 設定資料夾裡，就算找不到 vault 根目錄也只能唯讀（鐵則 S-1）。
 */
export class VaultLookupError extends Error {
  constructor(
    readonly insideObsidian: boolean,
    cause: unknown,
  ) {
    super(t('判定 vault 時查詢 Drive 失敗'), { cause });
    this.name = 'VaultLookupError';
  }
}

/**
 * 從檔案往上找 vault 根目錄。找不到（檔案不在任何 vault 裡）時回傳 null，以單檔模式開啟。
 * 中途查詢失敗時丟出 VaultLookupError（不能當成單檔模式，否則 `.obsidian` 裡的檔案會變成可以編輯）。
 * @param manualRoots 使用者手動指定的 vault（沒有 `.obsidian` 的資料夾，F-VAULT-4）：往上找到這些資料夾也算 vault 根目錄
 */
export async function findVault(
  drive: Pick<DriveClient, 'listChildren' | 'getMetadata'>,
  file: FileMeta,
  manualRoots: ReadonlySet<string> = new Set(),
): Promise<VaultInfo | null> {
  const folders: string[] = [];
  let parentId = file.parents?.[0];
  for (let depth = 0; parentId && depth < MAX_DEPTH; depth++) {
    const manual = manualRoots.has(parentId);
    let marker: FileMeta[];
    let folder: FileMeta;
    try {
      [marker, folder] = await Promise.all([
        manual ? Promise.resolve([]) : drive.listChildren(parentId, { name: '.obsidian', foldersOnly: true }),
        drive.getMetadata(parentId),
      ]);
    } catch (error) {
      throw new VaultLookupError(folders.includes('.obsidian'), error);
    }
    if (manual || marker.length > 0) {
      return { id: parentId, name: folder.name, filePath: [...folders.reverse(), file.name].join('/') };
    }
    folders.push(folder.name);
    parentId = folder.parents?.[0];
  }
  return null;
}

/** vault 的 `.obsidian` 資料夾 ID（依 DriveClient 分開記，換帳號或測試用的假 Drive 不會混在一起） */
const configFolders = new WeakMap<object, Map<string, string>>();

/**
 * 找 vault 的 `.obsidian` 資料夾（唯讀）；找到後記在記憶體，讀設定、日記範本設定、書籤時不用每次重新查。
 * 沒有 `.obsidian`（手動指定的 vault）時回傳 null，不記住（之後在 Obsidian 開啟過就會有）。
 */
export async function findConfigFolder(drive: Pick<DriveClient, 'listChildren'>, vaultId: string): Promise<string | null> {
  const known = configFolders.get(drive)?.get(vaultId);
  if (known) return known;
  const [config] = await drive.listChildren(vaultId, { name: '.obsidian', foldersOnly: true });
  if (!config) return null;
  const map = configFolders.get(drive) ?? new Map<string, string>();
  map.set(vaultId, config.id);
  configFolders.set(drive, map);
  return config.id;
}

/** 讀取 `.obsidian/app.json`（唯讀） */
export async function loadSettings(drive: DriveClient, vaultId: string): Promise<ObsidianSettings> {
  try {
    const configId = await findConfigFolder(drive, vaultId);
    if (!configId) return DEFAULT_SETTINGS;
    const [app] = await drive.listChildren(configId, { name: 'app.json' });
    if (!app) return DEFAULT_SETTINGS;
    return parseSettings(new TextDecoder().decode(await drive.download(app.id)));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface VaultListing {
  files: VaultFile[];
  /** 資料夾路徑（從根目錄起算，根目錄是空字串）→ 資料夾 ID；同名資料夾只記第一個 */
  folders: Map<string, string>;
  /**
   * 同一層有兩個以上同名資料夾的路徑（Drive 允許，電腦上不行）：清單把它們合在一起顯示，
   * 但不能在這裡建立筆記或資料夾（不知道該放哪一個，同名檢查也不完整）
   */
  duplicateFolders?: readonly string[];
}

/** Drive 的檔案資訊 → vault 中的檔案（只保留索引需要的欄位；沒有的欄位不放，存進 IndexedDB 時比較省） */
export function toVaultFile(file: FileMeta, path: string, parentId: string): VaultFile {
  const result: VaultFile = { id: file.id, path, name: file.name, parentId, mimeType: file.mimeType };
  if (file.md5Checksum) result.md5Checksum = file.md5Checksum;
  if (file.modifiedTime) result.modifiedTime = file.modifiedTime;
  if (file.size) result.size = file.size;
  return result;
}

/** 列出 vault 根目錄之下所有檔案（逐層、同時最多 8 個資料夾） */
export async function listVault(drive: Pick<DriveClient, 'listChildren'>, vaultId: string): Promise<VaultListing> {
  const files: VaultFile[] = [];
  const folders = new Map<string, string>([['', vaultId]]);
  const duplicates = new Set<string>();
  const queue: { id: string; path: string }[] = [{ id: vaultId, path: '' }];
  const visit = async (folder: { id: string; path: string }) => {
    for (const child of await drive.listChildren(folder.id)) {
      // 隱藏資料夾與檔案（.obsidian、.trash、.git…）比照 Obsidian 不列出
      if (child.name.startsWith('.')) continue;
      const path = folder.path ? `${folder.path}/${child.name}` : child.name;
      if (child.mimeType === FOLDER_MIME) {
        // 同名資料夾：路徑只記第一個（和 .obsidian 只讀第一個一致），底下的檔案照樣列出
        if (folders.has(path)) duplicates.add(path);
        else folders.set(path, child.id);
        queue.push({ id: child.id, path });
      } else if (!child.mimeType.startsWith('application/vnd.google-apps.')) {
        files.push(toVaultFile(child, path, folder.id));
      }
    }
  };
  // 工作池：佇列在處理過程中會變長，有空位就再派出去
  await new Promise<void>((resolve, reject) => {
    let active = 0;
    const pump = () => {
      while (active < CONCURRENCY && queue.length > 0) {
        const next = queue.shift();
        if (!next) break;
        active++;
        visit(next).then(() => {
          active--;
          pump();
        }, reject);
      }
      if (active === 0 && queue.length === 0) resolve();
    };
    pump();
  });
  return { files: files.sort((a, b) => a.path.localeCompare(b.path)), folders, duplicateFolders: [...duplicates].sort() };
}

/**
 * 在 Obsidian 設定資料夾（`.obsidian/`）裡的檔案：只能讀，絕不寫入（鐵則 S-1）。
 * 從 Drive 直接開啟 `.obsidian` 裡的 `.md`（例如外掛的說明檔）時，也只能唯讀。
 */
export function isProtectedPath(path: string): boolean {
  return path.split('/').some((part) => part === '.obsidian');
}

/** 檔案清單中的筆記（`.md`） */
export const isNote = (file: VaultFile) => isMarkdownName(file.name);

export type NewNotePlan =
  | { ok: true; name: string; folderPath: string; folderId: string }
  | { ok: false; message: string };

/**
 * 點擊未建立的筆記連結時，新筆記要放在哪裡、叫什麼名字（F-LINK-3）：
 * - 連結有資料夾（`[[資料夾/筆記]]`）：放在 vault 根目錄起算的那個資料夾，資料夾不存在時不建立（請在 Obsidian 建立）
 * - 否則依 Obsidian 的 newFileLocation：root、current（目前筆記的資料夾）、folder（newFileFolderPath，不存在時放根目錄）
 * 檔名要符合鐵則 S-17～S-20，同一個資料夾不能有同名（含只差大小寫）的檔案。
 */
export function planNewNote(
  target: string,
  fromPath: string,
  settings: ObsidianSettings,
  listing: VaultListing,
): NewNotePlan {
  const clean = stripMd(target.trim().replace(/^\/+/, ''));
  const name = normalizeName(`${baseName(clean)}.md`);
  const explicit = folderOf(clean);
  let folderPath: string;
  if (explicit) {
    const found = findFolderPath(explicit, listing);
    if (found === null) return { ok: false, message: t('資料夾「{0}」不存在，請先在 Obsidian 建立', explicit) };
    folderPath = found;
  } else if (settings.newFileLocation === 'current') {
    folderPath = folderOf(fromPath);
  } else if (settings.newFileLocation === 'folder' && listing.folders.has(settings.newFileFolderPath)) {
    folderPath = settings.newFileFolderPath;
  } else {
    folderPath = '';
  }
  return planNoteIn(folderPath, name, listing);
}

/**
 * 連結裡寫的資料夾路徑 → 清單中實際的資料夾路徑。比照連結解析：先找完全相同的，
 * 再不分大小寫、NFC／NFD 比對（只對到一個時才算，對到多個就當作找不到）
 */
function findFolderPath(path: string, listing: VaultListing): string | null {
  if (listing.folders.has(path)) return path;
  const key = nameKey(path);
  const matches = [...listing.folders.keys()].filter((candidate) => nameKey(candidate) === key);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/** 同名資料夾不能建立的原因（S-18） */
const duplicateFolderMessage = (path: string) =>
  t('雲端硬碟上有兩個以上名為「{0}」的資料夾，不確定要建在哪一個；請先在雲端硬碟或 Obsidian 整理成一個', path);

/** 資料夾（或它的上層）在 Drive 上有同名資料夾時，回傳不能建立的原因 */
function duplicateFolderProblem(folderPath: string, listing: VaultListing): string | null {
  const duplicate = listing.duplicateFolders?.find((path) => folderPath === path || folderPath.startsWith(`${path}/`));
  return duplicate === undefined ? null : duplicateFolderMessage(duplicate);
}

export type NoteFolderCheck =
  | { ok: true; vault: VaultInfo; folderPath: string }
  | { ok: false; reason: 'outside' | 'other-vault' | 'hidden' | 'duplicate'; message: string };

/**
 * 直接向 Drive 確認「可以在這個資料夾建立新筆記」（唯讀）：新筆記的網址、Drive「新增」選單用。
 * 網址裡的資料夾 ID 可以被改，不能直接相信，所以建立前一律重新確認：
 * - 往上找得到 vault，而且是指定的那一個 vault（有給 vaultId 時）
 * - 不在 `.obsidian` 或其他隱藏資料夾裡（鐵則 S-1、S-2）
 * - 從這個資料夾到 vault 根目錄，每一層都沒有另一個同名的資料夾（S-18，和 listVault 的 duplicateFolders 同一個規則）
 * 查詢失敗時照 findVault 丟出 VaultLookupError，由呼叫端當成暫時的錯誤。
 */
export async function verifyNoteFolder(
  drive: Pick<DriveClient, 'listChildren' | 'getMetadata'>,
  folderId: string,
  options: { vaultId?: string | null; manualRoots?: ReadonlySet<string> } = {},
): Promise<NoteFolderCheck> {
  // 用「這個資料夾裡的一個假想檔案」往上找，就能同時得到資料夾在 vault 中的路徑
  const info = await findVault(drive, { id: '', name: '新筆記.md', mimeType: 'text/markdown', parents: [folderId] }, options.manualRoots);
  if (!info) return { ok: false, reason: 'outside', message: t('這個資料夾不在 Obsidian vault 裡（往上找不到 .obsidian 資料夾）') };
  if (options.vaultId && info.id !== options.vaultId) {
    return { ok: false, reason: 'other-vault', message: t('這個資料夾不在目前的 vault 裡') };
  }
  const folderPath = folderOf(info.filePath);
  const parts = folderPath === '' ? [] : folderPath.split('/');
  if (parts.some((part) => part.startsWith('.'))) {
    return { ok: false, reason: 'hidden', message: t('不能在 .obsidian 或隱藏資料夾裡建立筆記') };
  }
  // 由內往外逐層檢查同名資料夾：第 depth 層的路徑是 parts 的前 (parts.length - depth) 段
  let id = folderId;
  for (let depth = 0; depth < parts.length; depth++) {
    const folder = await drive.getMetadata(id);
    const parent = folder.parents?.[0];
    if (!parent) break;
    const same = await drive.listChildren(parent, { name: folder.name, foldersOnly: true });
    if (same.length > 1) {
      return { ok: false, reason: 'duplicate', message: duplicateFolderMessage(parts.slice(0, parts.length - depth).join('/')) };
    }
    id = parent;
  }
  return { ok: true, vault: info, folderPath };
}

/**
 * 在指定的資料夾建立新筆記（檔案樹右鍵「在這裡新增筆記」，F-UI-2）：輸入的名稱沒有 `.md` 時自動加上。
 * 檢查與 planNewNote 相同：不在隱藏資料夾、檔名符合 S-17～S-20、同一個資料夾沒有同名檔案。
 */
export function planNoteIn(folderPath: string, input: string, listing: VaultListing): NewNotePlan {
  const trimmed = input.trim();
  const name = normalizeName(isMarkdownName(trimmed) ? trimmed : `${trimmed}.md`);
  // 不在 .obsidian 或其他隱藏資料夾裡建立筆記（鐵則 S-1、S-2）
  if (folderPath.split('/').some((part) => part.startsWith('.'))) {
    return { ok: false, message: t('不能在 .obsidian 或隱藏資料夾裡建立筆記') };
  }
  const folderId = listing.folders.get(folderPath);
  if (!folderId) return { ok: false, message: t('找不到資料夾「{0}」', folderPath) };
  const duplicated = duplicateFolderProblem(folderPath, listing);
  if (duplicated) return { ok: false, message: duplicated };
  const problem = checkFileName(trimmed === '' ? '' : name);
  if (problem) return { ok: false, message: describeProblem(problem) };
  const siblings = listing.files.filter((file) => file.parentId === folderId).map((file) => file.name);
  const duplicate = findDuplicate(name, siblings);
  if (duplicate) return { ok: false, message: describeProblem({ kind: 'duplicate', existing: duplicate }) };
  return { ok: true, name, folderPath, folderId };
}

/**
 * 在指定的資料夾底下建立新資料夾（檔案樹右鍵「在這裡新增資料夾」，F-UI-2）：
 * 名稱符合 S-17～S-20；同一層不能有同名（含只差大小寫）的資料夾或檔案；不在隱藏資料夾裡建立。
 */
export function planFolderIn(parentPath: string, input: string, listing: VaultListing): NewNotePlan {
  const name = normalizeName(input.trim());
  if (parentPath.split('/').some((part) => part.startsWith('.'))) {
    return { ok: false, message: t('不能在 .obsidian 或隱藏資料夾裡建立資料夾') };
  }
  const folderId = listing.folders.get(parentPath);
  if (!folderId) return { ok: false, message: t('找不到資料夾「{0}」', parentPath) };
  const duplicated = duplicateFolderProblem(parentPath, listing);
  if (duplicated) return { ok: false, message: duplicated };
  const problem = checkFileName(name);
  if (problem) return { ok: false, message: describeProblem(problem) };
  const prefix = parentPath ? `${parentPath}/` : '';
  const siblings = [
    ...[...listing.folders.keys()].filter((path) => path !== parentPath && path.startsWith(prefix) && !path.slice(prefix.length).includes('/')).map(baseName),
    ...listing.files.filter((file) => file.parentId === folderId).map((file) => file.name),
  ];
  const duplicate = findDuplicate(name, siblings);
  if (duplicate) return { ok: false, message: describeProblem({ kind: 'duplicate', existing: duplicate }) };
  return { ok: true, name, folderPath: prefix + name, folderId };
}

/**
 * 附件要放的資料夾（規格書 F-ATT-6，比照 Obsidian 的 attachmentFolderPath）：
 * `/` 或空白＝vault 根目錄；`./`＝目前筆記所在的資料夾；`./子資料夾`＝筆記所在處的子資料夾；其他＝從根目錄起算的資料夾。
 * 回傳資料夾路徑（根目錄是空字串）；路徑跑出 vault 或指到隱藏資料夾時回傳 null。
 */
export function attachmentFolder(setting: string, notePath: string): string | null {
  const value = setting.trim();
  let path: string;
  if (value === '' || value === '/') path = '';
  else if (value === '.' || value === './') path = folderOf(notePath);
  else if (value.startsWith('./')) path = [folderOf(notePath), value.slice(2)].filter(Boolean).join('/');
  else path = value;
  path = path.replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
  const parts = path === '' ? [] : path.split('/');
  if (parts.some((part) => part === '..' || part.startsWith('.'))) return null;
  return parts.join('/');
}

/** 貼上的圖片檔名（比照 Obsidian）：`Pasted image 20261022193005.png` */
export function pastedImageName(date: Date, extension: string): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `Pasted image ${stamp}.${extension}`;
}

/** 附件檔名留給「 1」「 2」重名編號的空間（位元組），編號後也不超過上限 */
const UNIQUE_SUFFIX_ROOM = 8;

/**
 * 拖曳進來的檔名改成所有裝置都能用的名稱（鐵則 S-17）：
 * 禁用字元換成「-」、去掉控制字元與開頭結尾的「.」和空白、Windows 保留名稱（CON.png）在主檔名後加「_」、
 * 太長時截短主檔名（保留副檔名）。結果一定通過 checkFileName。
 */
export function safeAttachmentName(name: string): string {
  let cleaned = normalizeName(name)
    .replace(new RegExp(FORBIDDEN.source, 'g'), '-')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '');
  if (cleaned === '') cleaned = 'attachment';
  const dot = cleaned.lastIndexOf('.');
  let base = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  const ext = dot > 0 ? cleaned.slice(dot) : '';
  if (isReservedName(cleaned)) base += '_';
  // 太長：一個字一個字截短主檔名（不切在字的中間），副檔名保留
  const encoder = new TextEncoder();
  const limit = MAX_NAME_BYTES - UNIQUE_SUFFIX_ROOM;
  while (base.length > 1 && encoder.encode(base + ext).length > limit) base = Array.from(base).slice(0, -1).join('');
  return `${base.replace(/[.\s]+$/, '') || 'attachment'}${ext}`;
}

/**
 * 同一個資料夾已經有同名檔案時（含只差大小寫、NFC／NFD，S-18～S-20），比照 Obsidian 在檔名後加上「 1」「 2」（鐵則 S-21）。
 */
export function uniqueAttachmentName(name: string, existing: readonly string[]): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  for (let n = 1; findDuplicate(candidate, existing); n++) candidate = `${base} ${n}${ext}`;
  return candidate;
}
