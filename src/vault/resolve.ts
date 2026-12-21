/**
 * 連結解析（規格書 3.3 節）：依 Obsidian 的規則找出 `[[X]]` 指向的檔案，以及插入連結時的寫法（F-LINK-6）。
 * 比對時不分大小寫、NFC 正規化，`.md` 副檔名可省略。
 */
import { isMarkdownName, nameKey } from './filename';

export interface VaultFile {
  id: string;
  /** 從 vault 根目錄起算的路徑，例如 `資料夾/筆記.md` */
  path: string;
  name: string;
  parentId: string;
  mimeType: string;
  /** Drive 上的內容雜湊（vault 索引用來判斷要不要重新下載；資料夾與 Google 文件沒有） */
  md5Checksum?: string;
  modifiedTime?: string;
  size?: string;
}

export interface Resolved {
  file: VaultFile | null;
  /** 有多個同名檔案（3.3 節第 4 點） */
  ambiguous: boolean;
}

export const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const stripMd = (path: string) => (isMarkdownName(path) ? path.slice(0, -3) : path);

/** 合併路徑並處理 `.` 與 `..`；超出 vault 根目錄時回傳 null */
export function joinPath(folder: string, relative: string): string | null {
  const parts = folder ? folder.split('/') : [];
  for (const part of relative.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

/**
 * 檔案清單的索引：路徑與檔名都先正規化（NFC＋小寫），解析連結時不用每次掃整個清單。
 * 解析順序見 resolve()（3.3 節）。
 */
export class LinkIndex {
  private readonly byPath = new Map<string, VaultFile>();
  private readonly byName = new Map<string, VaultFile[]>();

  constructor(readonly files: readonly VaultFile[]) {
    for (const file of files) {
      const path = nameKey(file.path);
      this.byPath.set(path, file);
      if (isMarkdownName(path)) this.byPath.set(path.slice(0, -3), file);
      const name = nameKey(file.name);
      for (const key of isMarkdownName(name) ? [name, name.slice(0, -3)] : [name]) {
        const list = this.byName.get(key) ?? [];
        list.push(file);
        this.byName.set(key, list);
      }
    }
  }

  private byPathKey(path: string): VaultFile | undefined {
    return this.byPath.get(nameKey(path.replace(/^\/+/, '')));
  }

  /**
   * 找出連結指向的檔案（3.3 節的順序）：
   * 1. 從 vault 根目錄的完整路徑 2. 從目前檔案所在資料夾的相對路徑 3. 檔名只對應到一個檔案
   * 4. 多個同名：路徑結尾符合 → 同資料夾 → 路徑最短，並標示有歧義 5. 找不到：未建立的筆記
   * markdown 為 true 時（Markdown 連結）先找相對路徑。
   */
  resolve(target: string, fromPath: string, markdown = false): Resolved {
    const path = target.trim();
    if (path === '') return { file: null, ambiguous: false };
    const currentFolder = folderOf(fromPath);
    const relative = joinPath(currentFolder, path);
    const absolute = this.byPathKey(path);
    const near = relative === null ? undefined : this.byPathKey(relative);
    const direct = markdown ? (near ?? absolute) : (absolute ?? near);
    if (direct) return { file: direct, ambiguous: false };

    const candidates = this.byName.get(nameKey(baseName(path))) ?? [];
    if (candidates.length === 0) return { file: null, ambiguous: false };
    if (candidates.length === 1) return { file: candidates[0] ?? null, ambiguous: false };

    const suffix = nameKey(path);
    const score = (file: VaultFile) => {
      const key = nameKey(file.path);
      return (
        (path.includes('/') && (key.endsWith(`/${suffix}`) || key.endsWith(`/${suffix}.md`)) ? 4 : 0) +
        (folderOf(file.path) === currentFolder ? 2 : 0)
      );
    };
    const ranked = [...candidates].sort((a, b) => score(b) - score(a) || a.path.length - b.path.length);
    return { file: ranked[0] ?? null, ambiguous: true };
  }
}

/** 單次解析（每次都建索引；大量解析請用 LinkIndex） */
export function resolveLink(files: readonly VaultFile[], target: string, fromPath: string, markdown = false): Resolved {
  return new LinkIndex(files).resolve(target, fromPath, markdown);
}

export interface LinkSettings {
  /** Obsidian 的 newLinkFormat */
  newLinkFormat: 'shortest' | 'relative' | 'absolute';
  /** Obsidian 的 useMarkdownLinks */
  useMarkdownLinks: boolean;
}

/** 相對路徑（可能有 `../`） */
function relativePath(fromFolder: string, to: string): string {
  const from = fromFolder ? fromFolder.split('/') : [];
  const target = to.split('/');
  let common = 0;
  while (common < from.length && common < target.length - 1 && from[common] === target[common]) common++;
  return [...from.slice(common).map(() => '..'), ...target.slice(common)].join('/');
}

/**
 * 插入連結時的路徑寫法（F-LINK-6，比照 Obsidian）：
 * - shortest：檔名在 vault 中唯一就只寫檔名，否則寫從根目錄的完整路徑
 * - relative：從目前檔案所在資料夾的相對路徑
 * - absolute：從 vault 根目錄的完整路徑
 * 雙向連結省略 `.md`；Markdown 連結保留副檔名並做 URL 編碼。
 */
export function linkPath(files: readonly VaultFile[], file: VaultFile, fromPath: string, settings: LinkSettings): string {
  let path: string;
  if (settings.newLinkFormat === 'relative') {
    path = relativePath(folderOf(fromPath), file.path);
  } else if (settings.newLinkFormat === 'absolute') {
    path = file.path;
  } else {
    const key = nameKey(file.name);
    const unique = files.filter((other) => nameKey(other.name) === key).length === 1;
    path = unique ? file.name : file.path;
  }
  if (settings.useMarkdownLinks) return path.split('/').map(encodeURIComponent).join('/');
  return stripMd(path);
}

/** 插入的完整連結文字 */
export function linkText(files: readonly VaultFile[], file: VaultFile, fromPath: string, settings: LinkSettings): string {
  const path = linkPath(files, file, fromPath, settings);
  return settings.useMarkdownLinks ? `[${stripMd(file.name)}](${path})` : `[[${path}]]`;
}
