/**
 * 介面偏好（編輯模式、深淺主題、唯讀模式）：存在這台電腦的瀏覽器（localStorage），
 * 不會寫進 Vault（鐵則 S-2）。瀏覽器禁止網站資料時用預設值。
 * 主題要在畫面出現前就決定（避免先閃一下另一個主題），所以用同步的 localStorage，不用 IndexedDB。
 */

import type { NoteTab } from './tabs';
import { defaultToolbarLayout, normalizeToolbarLayout, type ToolbarDevice, type ToolbarLayout } from './toolbar-layout';

const PREFIX = 'md-editor:';

export type ThemePref = 'system' | 'light' | 'dark';
/** 右側欄的分頁 */
export type RightTab = 'backlinks' | 'outline' | 'properties';
/** 左側欄的分頁 */
export type LeftTab = 'files' | 'search' | 'bookmarks';

/**
 * 公用電腦模式（N-SEC-8）開著時，含有筆記或 vault 名稱的設定只記在這個分頁（sessionStorage），關掉分頁就沒了：
 * 分頁、最近開過、展開的資料夾、最近用過的 vault（含名稱）、手動指定的 vault
 */
const SESSION_ONLY = /^(?:(?:tabs|recent|expanded):|vaults$|manualVaults$)/;

function storageFor(key: string): Storage {
  return SESSION_ONLY.test(key) && isPublicComputer() ? sessionStorage : localStorage;
}

function read(key: string): string | null {
  try {
    return storageFor(key).getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    storageFor(key).setItem(PREFIX + key, value);
  } catch {
    // 無法保存：這次有效，下次回到預設值
  }
}

/**
 * 公用電腦模式（規格書 N-SEC-8，在別人的電腦上使用）：筆記內容、索引、附件快取只放在記憶體，關掉分頁就沒了；
 * 只保留還沒上傳的草稿（上傳後立即刪除）。這個設定本身記在 localStorage（不含任何筆記資料）。
 */
export function isPublicComputer(): boolean {
  try {
    return localStorage.getItem(`${PREFIX}publicComputer`) === 'true';
  } catch {
    return false;
  }
}

export function setPublicComputer(value: boolean): void {
  try {
    if (value) localStorage.setItem(`${PREFIX}publicComputer`, 'true');
    else localStorage.removeItem(`${PREFIX}publicComputer`);
  } catch {
    // 無法保存
  }
}

export const prefs = {
  get mode(): 'live' | 'source' | 'reading' {
    const value = read('mode');
    return value === 'source' || value === 'reading' ? value : 'live';
  },
  set mode(value: 'live' | 'source' | 'reading') {
    write('mode', value);
  },
  get theme(): ThemePref {
    const value = read('theme');
    return value === 'light' || value === 'dark' ? value : 'system';
  },
  set theme(value: ThemePref) {
    write('theme', value);
  },
  /** 筆記內容的字體大小（px，F-THEME-5）：編輯、即時預覽、閱讀模式；只記在這台裝置 */
  get noteFontSize(): number {
    return clampFontSize(read('noteFontSize'), NOTE_FONT_RANGE);
  },
  set noteFontSize(value: number) {
    write('noteFontSize', String(clampFontSize(String(value), NOTE_FONT_RANGE)));
  },
  /** 介面（側欄、選單、工具列、狀態列）的字體大小（px，F-THEME-5）：只記在這台裝置 */
  get uiFontSize(): number {
    return clampFontSize(read('uiFontSize'), UI_FONT_RANGE);
  },
  set uiFontSize(value: number) {
    write('uiFontSize', String(clampFontSize(String(value), UI_FONT_RANGE)));
  },
  /**
   * 手機（窄螢幕）開啟筆記時先用閱讀模式（F-UI-5）：手機上多半是看筆記，點「編輯」才進入編輯，也避免誤觸改到內容。
   * 預設開啟；只影響這台裝置，電腦版不受影響
   */
  get mobileReading(): boolean {
    return read('mobileReading') !== 'false';
  },
  set mobileReading(value: boolean) {
    write('mobileReading', String(value));
  },
  /** 限制行寬（F-THEME-6）：筆記內容最寬約 46 個字，方便閱讀；關掉時佔滿整個寬度（大螢幕、寬表格）。預設開啟 */
  get readableWidth(): boolean {
    return read('readableWidth') !== 'false';
  },
  set readableWidth(value: boolean) {
    write('readableWidth', String(value));
  },
  /** 顯示格式工具列（F-ED-11，電腦版）：熟悉快捷鍵的人可以收起來，多一列空間給筆記。預設顯示 */
  get toolbarVisible(): boolean {
    return read('toolbarVisible') !== 'false';
  },
  set toolbarVisible(value: boolean) {
    write('toolbarVisible', String(value));
  },
  /**
   * 格式工具列的按鈕順序與顯示（F-ED-11）：電腦版、手機版各一份，只記在這台裝置。
   * 格式不對（被手動改壞）或還沒設定過時用預設值
   */
  toolbarLayout(device: ToolbarDevice): ToolbarLayout {
    try {
      const raw = read(`toolbarLayout:${device}`);
      return raw === null ? defaultToolbarLayout(device) : normalizeToolbarLayout(JSON.parse(raw), device);
    } catch {
      return defaultToolbarLayout(device);
    }
  },
  setToolbarLayout(device: ToolbarDevice, layout: ToolbarLayout): void {
    write(`toolbarLayout:${device}`, JSON.stringify(layout));
  },
  /**
   * 專注模式（F-UI-15）：只顯示筆記。只記在這個瀏覽器分頁（sessionStorage）：切換筆記時維持，
   * 關掉分頁或重新開啟 App 就回到一般畫面，免得下次打開找不到側欄
   */
  get focusMode(): boolean {
    try {
      return sessionStorage.getItem(PREFIX + 'focusMode') === 'true';
    } catch {
      return false;
    }
  },
  set focusMode(value: boolean) {
    try {
      if (value) sessionStorage.setItem(PREFIX + 'focusMode', 'true');
      else sessionStorage.removeItem(PREFIX + 'focusMode');
    } catch {
      // 無法保存：切換筆記後回到一般畫面
    }
  },
  /** 唯讀模式（F-SAVE-10）：所有筆記都只能瀏覽、不能寫入 */
  get readOnly(): boolean {
    return read('readOnly') === 'true';
  },
  set readOnly(value: boolean) {
    write('readOnly', String(value));
  },
  /** 左側欄（檔案樹）是否展開（F-UI-10），預設展開 */
  get sidebarOpen(): boolean {
    return read('sidebarOpen') !== 'false';
  },
  set sidebarOpen(value: boolean) {
    write('sidebarOpen', String(value));
  },
  /** 左側欄寬度（px），拖曳調整後記住 */
  get sidebarWidth(): number {
    return clampSidebar(Number(read('sidebarWidth')) || DEFAULT_SIDEBAR_WIDTH);
  },
  set sidebarWidth(value: number) {
    write('sidebarWidth', String(Math.round(clampSidebar(value))));
  },
  /** 右側欄（反向連結、大綱，F-UI-9）是否展開，預設展開（視窗太窄時畫面會先收起來，但不改這個設定） */
  get rightOpen(): boolean {
    return read('rightOpen') !== 'false';
  },
  set rightOpen(value: boolean) {
    write('rightOpen', String(value));
  },
  get rightWidth(): number {
    return clampSidebar(Number(read('rightWidth')) || DEFAULT_RIGHT_WIDTH);
  },
  set rightWidth(value: number) {
    write('rightWidth', String(Math.round(clampSidebar(value))));
  },
  /** 檔案樹顯示所有檔案（F-UI-1）；預設只顯示筆記與附件 */
  get showAllFiles(): boolean {
    return read('showAllFiles') === 'true';
  },
  set showAllFiles(value: boolean) {
    write('showAllFiles', String(value));
  },
  /** 左側欄上次看的分頁 */
  get leftTab(): LeftTab {
    const value = read('leftTab');
    return value === 'search' || value === 'bookmarks' ? value : 'files';
  },
  set leftTab(value: LeftTab) {
    write('leftTab', value);
  },
  /**
   * 全文搜尋的文字：只記在這個分頁（sessionStorage），點搜尋結果換到另一篇時不會清掉；
   * 關掉分頁或「登出並清除本機資料」就沒了。
   */
  get searchQuery(): string {
    try {
      return sessionStorage.getItem(PREFIX + 'searchQuery') ?? '';
    } catch {
      return '';
    }
  },
  set searchQuery(value: string) {
    try {
      sessionStorage.setItem(PREFIX + 'searchQuery', value);
    } catch {
      // 無法保存：切換筆記後搜尋文字會清空
    }
  },
  /** 右側欄上次看的分頁 */
  get rightTab(): RightTab {
    const value = read('rightTab');
    return value === 'outline' || value === 'properties' ? value : 'backlinks';
  },
  set rightTab(value: RightTab) {
    write('rightTab', value);
  },
  /** 檔案樹中展開的資料夾（每個 vault 各自記住） */
  expandedFolders(vaultId: string): string[] {
    return readList(`expanded:${vaultId}`);
  },
  setExpandedFolders(vaultId: string, paths: readonly string[]): void {
    write(`expanded:${vaultId}`, JSON.stringify(paths));
  },
  /** 最近開過的筆記（檔案 ID，最近的在前面；快速切換用，每個 vault 各自記住） */
  recentFiles(vaultId: string): string[] {
    return readList(`recent:${vaultId}`);
  },
  setRecentFiles(vaultId: string, ids: readonly string[]): void {
    write(`recent:${vaultId}`, JSON.stringify(ids));
  },
  /** 開啟的筆記分頁（F-UI-7，每個 vault 各自記住，重新開啟 App 時還原） */
  openTabs(vaultId: string): NoteTab[] {
    try {
      const value: unknown = JSON.parse(read(`tabs:${vaultId}`) ?? '[]');
      if (!Array.isArray(value)) return [];
      return value.filter(
        (item): item is NoteTab =>
          !!item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.path === 'string',
      );
    } catch {
      return [];
    }
  },
  setOpenTabs(vaultId: string, tabs: readonly NoteTab[]): void {
    write(`tabs:${vaultId}`, JSON.stringify(tabs));
  },
  /** 每個分頁離開時的游標與捲動位置（只記在這個瀏覽器分頁，sessionStorage），切回來時還原 */
  tabView(fileId: string): { pos: number; scroll: number } | null {
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem(`${PREFIX}view:${fileId}`) ?? 'null');
      const view = value as { pos?: unknown; scroll?: unknown } | null;
      return view && typeof view.pos === 'number' && typeof view.scroll === 'number' ? { pos: view.pos, scroll: view.scroll } : null;
    } catch {
      return null;
    }
  },
  setTabView(fileId: string, view: { pos: number; scroll: number }): void {
    try {
      sessionStorage.setItem(`${PREFIX}view:${fileId}`, JSON.stringify(view));
    } catch {
      // 無法保存：切回來時從頭開始
    }
  },
  /** 最近用過的 vault（F-VAULT-3，最近的在前面） */
  recentVaults(): { id: string; name: string }[] {
    try {
      const value: unknown = JSON.parse(read('vaults') ?? '[]');
      if (!Array.isArray(value)) return [];
      return value.filter((item): item is { id: string; name: string } => !!item && typeof item.id === 'string' && typeof item.name === 'string');
    } catch {
      return [];
    }
  },
  setRecentVaults(vaults: readonly { id: string; name: string }[]): void {
    write('vaults', JSON.stringify(vaults));
  },
  /**
   * 手動指定的 vault（F-VAULT-4、F-OPEN-6）：沒有 `.obsidian` 的資料夾，使用者確認後當作 vault。
   * 只記資料夾 ID 在這台電腦，不在 Drive 建立 `.obsidian` 或任何檔案（鐵則 S-1、S-2）。
   */
  manualVaults(): string[] {
    return readList('manualVaults');
  },
  addManualVault(vaultId: string): void {
    write('manualVaults', JSON.stringify([vaultId, ...this.manualVaults().filter((id) => id !== vaultId)]));
  },
  /**
   * 首頁自動登入（F-OPEN-10、規格書 7.1）：登入過一次就記下標記與帳號 email（只當作 login_hint，不是憑證），
   * 之後打開首頁自動靜默登入。公用電腦模式不記 email。「登出並清除本機資料」會清掉整個 localStorage。
   */
  get homeAccount(): { email: string | null } | null {
    if (read('homeSignIn') !== 'true') return null;
    return { email: isPublicComputer() ? null : read('homeEmail') || null };
  },
  set homeAccount(value: { email: string | null } | null) {
    try {
      if (!value) {
        localStorage.removeItem(PREFIX + 'homeSignIn');
        localStorage.removeItem(PREFIX + 'homeEmail');
        return;
      }
      localStorage.setItem(PREFIX + 'homeSignIn', 'true');
      if (value.email && !isPublicComputer()) localStorage.setItem(PREFIX + 'homeEmail', value.email);
      else localStorage.removeItem(PREFIX + 'homeEmail');
    } catch {
      // 無法保存：下次打開首頁要自己按登入
    }
  },
  /** 從清單移除 vault：一併刪掉這個 vault 的分頁、最近開過、展開的資料夾、手動指定的記錄（F-VAULT-4） */
  forgetVault(vaultId: string): void {
    write('manualVaults', JSON.stringify(this.manualVaults().filter((id) => id !== vaultId)));
    for (const key of [`tabs:${vaultId}`, `recent:${vaultId}`, `expanded:${vaultId}`]) {
      try {
        localStorage.removeItem(PREFIX + key);
        sessionStorage.removeItem(PREFIX + key);
      } catch {
        // 無法存取：本來就沒存
      }
    }
    this.setRecentVaults(this.recentVaults().filter((vault) => vault.id !== vaultId));
  },
  /** 命令面板最近用過的命令（最近的在前面） */
  get recentCommands(): string[] {
    return readList('recentCommands');
  },
  set recentCommands(ids: string[]) {
    write('recentCommands', JSON.stringify(ids));
  },
};

export const DEFAULT_SIDEBAR_WIDTH = 260;
export const DEFAULT_RIGHT_WIDTH = 280;
/** 視窗比這個窄時，開啟筆記先收起右側欄，保住編輯區的可讀寬度（2026-10-22 使用者確認的版面） */
export const RIGHT_SIDEBAR_MIN_WINDOW = 1280;
export const MIN_SIDEBAR_WIDTH = 180;
export const MAX_SIDEBAR_WIDTH = 480;

function clampSidebar(width: number): number {
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
}

/** 讀出字串清單；格式不對（被手動改壞）時當作空的 */
function readList(key: string): string[] {
  try {
    const value: unknown = JSON.parse(read(key) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** 字體大小的範圍與預設值（px）：介面太大會擠壞標題列與側欄，所以上限比筆記小 */
export const NOTE_FONT_RANGE = { min: 12, max: 28, default: 16 } as const;
export const UI_FONT_RANGE = { min: 12, max: 20, default: 16 } as const;

/** 讀到的值不是數字或超出範圍時：用預設值或夾在範圍內 */
export function clampFontSize(raw: string | null, range: { min: number; max: number; default: number }): number {
  const value = Math.round(Number(raw));
  if (raw === null || raw === '' || !Number.isFinite(value)) return range.default;
  return Math.min(range.max, Math.max(range.min, value));
}

/**
 * 套用字體大小（F-THEME-5）：
 * - 介面：<html> 的字體大小（介面的文字都用 rem，跟著縮放）
 * - 筆記：CSS 變數 --note-font-size（編輯區用 px 指定，不受介面大小影響，兩者各自獨立）
 */
export function applyFontSizes(noteSize: number, uiSize: number): void {
  const root = document.documentElement;
  root.style.fontSize = uiSize === UI_FONT_RANGE.default ? '' : `${uiSize}px`;
  root.style.setProperty('--note-font-size', `${noteSize}px`);
}

/** 套用主題到 <html data-theme>：system 時移除，跟隨作業系統 */
export function applyTheme(theme: ThemePref): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
