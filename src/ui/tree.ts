/**
 * 左側檔案樹的資料（規格書 F-UI-1、F-UI-4）：把 vault 索引的檔案清單與資料夾清單排成樹狀。
 * 排序比照 Obsidian 預設：資料夾在前、檔案在後，各自依名稱排序（數字依大小，例如「筆記2」在「筆記10」前面）。
 * 隱藏資料夾（`.obsidian`、`.trash`…）在列出 vault 時就已經略過。只整理資料，不碰 Drive。
 */
import { dateLocale, t } from '../i18n';
import { isMarkdownName } from '../vault/filename';
import { stripMd, type VaultFile } from '../vault/resolve';

export interface FolderNode {
  kind: 'folder';
  id: string;
  name: string;
  /** 從 vault 根目錄起算的路徑；根目錄是空字串 */
  path: string;
  children: TreeNode[];
}

export interface FileNode {
  kind: 'file';
  file: VaultFile;
}

export type TreeNode = FolderNode | FileNode;

const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });

/** 排出整棵樹；根節點是 vault 根目錄 */
export function buildTree(files: readonly VaultFile[], folders: ReadonlyMap<string, string>, rootName = ''): FolderNode {
  const root: FolderNode = { kind: 'folder', id: folders.get('') ?? '', name: rootName, path: '', children: [] };
  const byPath = new Map<string, FolderNode>([['', root]]);
  // 先依路徑長短建立資料夾，確保上層一定先建好
  for (const [path, id] of [...folders].sort((a, b) => a[0].split('/').length - b[0].split('/').length)) {
    if (path === '') continue;
    const cut = path.lastIndexOf('/');
    const parent = byPath.get(cut < 0 ? '' : path.slice(0, cut));
    if (!parent) continue;
    const node: FolderNode = { kind: 'folder', id, name: path.slice(cut + 1), path, children: [] };
    parent.children.push(node);
    byPath.set(path, node);
  }
  for (const file of files) {
    const cut = file.path.lastIndexOf('/');
    byPath.get(cut < 0 ? '' : file.path.slice(0, cut))?.children.push({ kind: 'file', file });
  }
  for (const folder of byPath.values()) folder.children.sort(compareNodes);
  return root;
}

function compareNodes(a: TreeNode, b: TreeNode): number {
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
  return collator.compare(a.kind === 'folder' ? a.name : a.file.name, b.kind === 'folder' ? b.name : b.file.name);
}

/** 預設顯示的檔案（F-UI-1）：筆記與常見的附件（圖片、PDF、音訊、影片）；其他（.canvas、.json…）切換「顯示所有檔案」才出現 */
const ATTACHMENT = /\.(md|png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|m4a|ogg|flac|mp4|webm|mov|mkv)$/i;

export function isShownByDefault(file: VaultFile): boolean {
  return ATTACHMENT.test(file.name);
}

/** 某個檔案所在的每一層資料夾路徑（開啟筆記時自動展開，F-UI-4） */
export function ancestorsOf(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** 檔案樹上顯示的名稱：筆記省略 `.md`，附件保留完整檔名 */
export function displayName(file: VaultFile): { name: string; ext: string | null } {
  if (isMarkdownName(file.name)) return { name: stripMd(file.name), ext: null };
  const dot = file.name.lastIndexOf('.');
  return dot > 0 ? { name: file.name.slice(0, dot), ext: file.name.slice(dot + 1).toLowerCase() } : { name: file.name, ext: null };
}

/**
 * 檔案樹上滑鼠停留時的說明（F-UI-1）：完整路徑＋最後修改時間，同名的筆記比較好分辨。
 * 時間用這台電腦的時區、24 小時制；Drive 沒給修改時間時只顯示路徑。
 */
export function fileTooltip(file: Pick<VaultFile, 'path' | 'modifiedTime'>): string {
  const time = file.modifiedTime ? new Date(file.modifiedTime) : null;
  if (!time || Number.isNaN(time.getTime())) return file.path;
  const text = time.toLocaleString(dateLocale(), {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return t('{0}\n修改時間：{1}', file.path, text);
}
