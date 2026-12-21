<!--
  編輯器主畫面（Phase 1 第一批）：檔名列、格式工具列、提示列、編輯區、狀態列（安全狀態）。
  從 Drive「開啟工具」進來，已由 App 轉址登入。從首頁「開啟 vault」進來時（browse，F-OPEN-10）還沒有筆記：
  只顯示檔案樹與歡迎畫面，從檔案樹或 Ctrl+O 選一篇再開啟。自動儲存見 sync/autosave.ts，本機草稿見 sync/drafts.ts。
  背景偵測遠端變更見 sync/remote-watch.ts，衝突對話框見 ConflictDialog.svelte。
  設計方向見 DESIGN.md 與 .impeccable/surfaces/index-html.md。
-->
<script lang="ts">
  import { dateLocale, t } from '../i18n';
  import { Compartment, type Extension } from '@codemirror/state';
  import { EditorView } from '@codemirror/view';
  import {
    BookOpen,
    ChevronDown,
    Coffee,
    Command,
    Ellipsis,
    Eye,
    FileCode,
    FileText,
    Bookmark,
    FileSearch,
    Folder,
    FolderSearch,
    History,
    House,
    Info,
    Keyboard,
    LoaderCircle,
    Lock,
    LogOut,
    Minimize,
    Moon,
    PanelLeft,
    PanelRight,
    PencilLine,
    Search,
    Sun,
    SunMoon,
    TriangleAlert,
    X,
  } from '@lucide/svelte';
  import { onMount, tick, untrack } from 'svelte';
  import { signIn, type Session } from '../auth/google';
  import { DriveClient, DriveError, type FileMeta, FOLDER_MIME } from '../drive/client';
  import { jumpToAnchor } from '../editor/anchors';
  import type { LinkAt } from '../editor/links';
  import { linkStatus } from '../editor/live-preview';
  import { wikiLinkCompletion } from '../editor/wikilink-complete';
  import { checkFileName, describeProblem, findDuplicate } from '../vault/filename';
  import { folderOf, LinkIndex, linkPath, stripMd, type VaultFile } from '../vault/resolve';
  import { createWorkerParser } from '../index/parser-client';
  import { indexStore, noteCache } from '../index/store';
  import { type IndexProgress, VaultIndex, type VaultIndexState } from '../index/vault-index';
  import {
    DEFAULT_SETTINGS,
    findVault,
    isNote,
    isProtectedPath,
    loadSettings,
    attachmentFolder,
    pastedImageName,
    planFolderIn,
    planNoteIn,
    safeAttachmentName,
    toVaultFile,
    uniqueAttachmentName,
    VaultLookupError,
    verifyNoteFolder,
    type ObsidianSettings,
    planNewNote,
    type VaultInfo,
    type VaultListing,
  } from '../vault/vault';
  import { type Jump, type NewNote, newNoteUrl, noteUrl, type VaultHint, vaultUrl } from './routes';
  import DrivePicker from './DrivePicker.svelte';
  import { createDriveBrowser, type FolderCrumb } from '../drive/picker';
  import FileTree from './FileTree.svelte';
  import RightSidebar from './RightSidebar.svelte';
  import SearchPane from './SearchPane.svelte';
  import BookmarksPane from './BookmarksPane.svelte';
  import { type BookmarkFile, EMPTY_BOOKMARKS, lastBookmarks, loadBookmarks } from '../vault/bookmarks';
  import CommandPalette from './CommandPalette.svelte';
  import { formatCommands, type PaletteCommand } from './commands';
  import TabBar from './TabBar.svelte';
  import OpLogPanel from './OpLogPanel.svelte';
  import ShortcutsDialog from './ShortcutsDialog.svelte';
  import { isShortcutsKey, SHORTCUTS_KEY, WELCOME_SHORTCUTS } from './shortcuts';
  import VaultMenu from './VaultMenu.svelte';
  import SponsorLink from './SponsorLink.svelte';
  import { sponsorUrl } from './sponsor';
  import ThemeMenu from './ThemeMenu.svelte';
  import MobilePopover from './MobilePopover.svelte';
  import { isTouchDevice, swipeCloses, trackVisualViewport } from './mobile';
  import { type OpAction, opLog } from '../sync/oplog';
  import { closeOtherTabs, closeTab, closeTabsToRight, moveTab, neighborTab, type NoteTab, openInTabs } from './tabs';
  import { countChars, readingMinutes, selectedChars } from './text-stats';
  import {
    adjacentDailyNote,
    type DailySettings,
    dailyNotePath,
    dateOfDailyNote,
    DEFAULT_DAILY,
    DEFAULT_TEMPLATES,
    fillTemplate,
    findDailyNote,
    loadPluginSettings,
    type TemplateSettings,
    templateFiles,
    titleOf,
  } from '../vault/daily';
  import { openSearchPanel } from '@codemirror/search';
  import { activeOutlineIndex, type OutlineItem, outlineOf } from '../editor/outline';
  import { frontmatterOf, type Properties } from '../editor/properties';
  import { type EmbedFile, embedKindOf, embedSource, imageMimeType } from '../editor/embeds';
  import { linkedLines, linkedMentions, type Mention, unlinkedMentions } from '../index/backlinks';
  import QuickSwitcher from './QuickSwitcher.svelte';
  import { pushRecent } from './switcher';
  import { ancestorsOf, buildTree, fileTooltip, type FolderNode, isShownByDefault } from './tree';
  import type { DriveOpenState } from '../drive/state';
  import {
    createEditor,
    type EditorMode,
    replaceDocument,
    setEditorMode,
    setEditorReadOnly,
  } from '../editor/create-editor';
  import { Autosave, type SaveOutcome, type SaveStatus } from '../sync/autosave';
  import {
    decideRestore,
    type Draft,
    draftStore,
    DraftWriter,
    newNoteDraftId,
    type RestoreDecision,
  } from '../sync/drafts';
  import { compareRemote, RemoteWatch } from '../sync/remote-watch';
  import { TabCoordinator } from '../sync/tab-coordinator';
  import ConflictDialog from './ConflictDialog.svelte';
  import {
    applyFontSizes,
    applyTheme,
    NOTE_FONT_RANGE,
    UI_FONT_RANGE,
    isPublicComputer,
    MAX_SIDEBAR_WIDTH,
    MIN_SIDEBAR_WIDTH,
    prefs,
    setPublicComputer,
    type LeftTab,
    RIGHT_SIDEBAR_MIN_WINDOW,
    type RightTab,
    type ThemePref,
  } from './prefs';
  import { checkBeforeSave } from '../sync/save-guard';
  import { decodeNote, encodeNote, type NoteFormat, type ReadOnlyReason } from '../vault/text-codec';
  import SafetyStatus from './SafetyStatus.svelte';
  import SignOut from './SignOut.svelte';
  import Toolbar from './Toolbar.svelte';
  import ToolbarCustomizer from './ToolbarCustomizer.svelte';
  import type { ToolbarDevice, ToolbarLayout } from './toolbar-layout';
  import { roving } from './roving';

  let {
    state: open,
    session: initialSession,
    jump = null,
    create = null,
    vaultHint = null,
    browse = null,
    navigate = (url: string) => location.assign(url),
    onsession = () => undefined,
  }: {
    state: DriveOpenState;
    session: Session;
    /** 開啟後捲動到的標題或區塊（從連結開的新分頁） */
    jump?: Jump | null;
    /** 點擊未建立的筆記連結：開始輸入才在 Drive 建立檔案（F-LINK-3） */
    create?: NewNote | null;
    /** 從檔案樹或快速切換開過來：已知所屬的 vault，不用再往上找 */
    vaultHint?: VaultHint | null;
    /** 只開 vault、還沒選筆記（從首頁開啟，F-OPEN-10）：vault 根目錄的資料夾 ID */
    browse?: string | null;
    /** 在這個分頁換到另一篇筆記（不重新載入頁面，見 App.svelte） */
    navigate?: (url: string, hint?: VaultHint | null) => void;
    /** 重新登入後換了新的憑證：讓 App 記住，切換筆記時沿用 */
    onsession?: (session: Session) => void;
  } = $props();

  /** 檔案 ID；新筆記在建立之前、以及只開 vault 時（browse）是空字串 */
  let fileId = $state(untrack(() => open.fileId));
  /** 只開 vault、沒有筆記：不建立編輯器，主畫面顯示歡迎畫面 */
  const browsing = untrack(() => !!browse && !open.fileId && !create);
  /** 單檔模式下「指定 vault…」的選擇視窗（F-OPEN-6）：從這篇筆記所在的資料夾開始瀏覽 */
  let pickVault = $state.raw<FolderCrumb[] | null>(null);
  /** 所屬的 vault（F-OPEN-5）；找不到時是單檔模式（F-OPEN-6） */
  let vault = $state.raw<VaultInfo | null>(null);
  let vaultStatus = $state<'loading' | 'files' | 'ready' | 'single' | 'error'>('loading');
  let listing: VaultListing | null = null;
  let linkIndex: LinkIndex | null = null;
  let settings: ObsidianSettings = DEFAULT_SETTINGS;
  /** vault 索引（規格書 6.5）：檔案清單與筆記解析結果，背景更新 */
  let vaultIndex: VaultIndex | null = null;
  let disposeParser: () => void = () => undefined;
  /** 索引下載解析中的進度（狀態列顯示「索引中 120/480」） */
  let indexProgress = $state.raw<IndexProgress | null>(null);
  /** 筆記的別名（`[[` 自動完成用） */
  let aliasEntries = $state.raw<{ file: VaultFile; alias: string }[]>([]);
  /** 上次套用的檔案清單（檔名、路徑沒變時不重設編輯器的連結功能） */
  let filesSignature = '';

  /** 左側欄（檔案樹，F-UI-1、F-UI-10）：展開狀態與寬度記在這台電腦 */
  /**
   * 窄螢幕（手機、直立的小平板）：左右側欄改成蓋在內容上面的抽屜，預設收起，選了筆記就自動收起；
   * 開關不寫回偏好設定（電腦上記住的開關不受手機影響）。2026-11-01 使用者回報手機版面擠壞。
   */
  const NARROW_QUERY = '(max-width: 768px)';
  let narrow = $state(window.matchMedia(NARROW_QUERY).matches);
  /** 觸控裝置（手機、平板）：多半沒有實體鍵盤，不顯示快捷鍵提示；開筆記時不主動彈出螢幕鍵盤 */
  const touch = isTouchDevice();
  /** 編輯器有焦點（手機上就是螢幕鍵盤開著）：手機版的格式工具列只在這時出現，貼在鍵盤上方 */
  let editing = $state(false);
  /** 手機版的彈出面板（F-UI-5）：標題列的「更多」、已開啟的筆記、狀態列的詳細資訊 */
  let moreOpen = $state(false);
  let tabListOpen = $state(false);
  let statusDetailsOpen = $state(false);
  /** 登出對話框（手機版從「更多」選單打開） */
  let signOut = $state<{ openDialog: () => Promise<void> } | null>(null);
  /** 在抽屜上滑動的起點：往外滑收起抽屜 */
  let swipeStart: { x: number; y: number } | null = null;
  let sidebarOpen = $state(prefs.sidebarOpen && !window.matchMedia(NARROW_QUERY).matches);
  let sidebarWidth = $state(prefs.sidebarWidth);
  /** 檔案樹的資料夾；檔案樹依「顯示所有檔案」的設定，從索引的檔案清單排出來 */
  let treeFolders = $state.raw<ReadonlyMap<string, string> | null>(null);
  let showAllFiles = $state(prefs.showAllFiles);
  let expanded = $state.raw<ReadonlySet<string>>(new Set());
  let treeFiles = $state.raw<VaultFile[]>([]);
  const treeRoot: FolderNode | null = $derived(
    treeFolders ? buildTree(showAllFiles ? treeFiles : treeFiles.filter(isShownByDefault), treeFolders, vault?.name ?? '') : null,
  );
  /** 快速切換（Ctrl+O，F-UI-5） */
  let switcherOpen = $state(false);
  let recentIds = $state.raw<string[]>([]);
  /** 正在切換到另一篇（等這篇存回 Drive） */
  let switching = false;

  /** 左側欄的分頁：檔案樹、全文搜尋（F-UI-6） */
  let leftTab = $state<LeftTab>(prefs.leftTab);
  /** Obsidian 的書籤（F-PLUG-6，只讀）：先用這個分頁上次讀到的，背景再跟 Drive 核對 */
  let bookmarks = $state.raw<BookmarkFile>(EMPTY_BOOKMARKS);
  let bookmarkStatus = $state<'loading' | 'ready' | 'error'>('loading');
  let bookmarkLoading = false;
  let searchQuery = $state(prefs.searchQuery);
  /** 按 Ctrl+Shift+F 時加 1，讓搜尋框取得焦點 */
  let searchFocus = $state(0);
  /**
   * 貼上或拖曳的附件（F-ATT-6、F-ATT-7）：
   * - uploading：上傳中的數量（狀態列顯示）
   * - pendingUpload：附件資料夾不存在，等使用者確認要不要建立；或上傳失敗，等使用者按重試
   * 每一批記下要插入嵌入語法的位置，使用者在上傳期間繼續打字時跟著位移。
   */
  let uploading = $state(0);
  let pendingUpload = $state.raw<{ files: File[]; at: { pos: number }; reason: 'folder' | 'failed'; folder: string; message?: string } | null>(null);
  const insertPoints = new Set<{ pos: number }>();
  /** 圖片的 blob URL（這個分頁內共用，不重複下載） */
  const imageUrls = new Map<string, Promise<string>>();
  /** 嵌入筆記的文字（檔案 ID＋內容雜湊 → 文字），這個編輯器內共用 */
  const noteTexts = new Map<string, Promise<string>>();
  /** App 內的筆記分頁（F-UI-7）；新筆記建立之前另外顯示一個暫時的分頁 */
  let noteTabs = $state.raw<NoteTab[]>([]);
  const NEW_TAB = '\u0000new';
  const shownTabs = $derived(
    !fileId && create && vault ? [...noteTabs, { id: NEW_TAB, title: stripMd(create.name), path: vault.filePath }] : noteTabs,
  );
  /** vault 切換選單（F-VAULT-3）：點狀態列的 vault 名稱打開 */
  let vaultMenuOpen = $state(false);
  let recentVaults = $state.raw<{ id: string; name: string }[]>(prefs.recentVaults());
  /** 公用電腦模式（N-SEC-8）：開啟時狀態列標示出來 */
  const publicComputer = isPublicComputer();
  /** 操作記錄面板（鐵則 S-22）：點狀態列的安全狀態打開 */
  let opLogOpen = $state(false);
  /** 日記與範本的設定（F-PLUG-1～3，只讀自 .obsidian） */
  let dailySettings: DailySettings = DEFAULT_DAILY;
  let templateSettings = $state.raw<TemplateSettings>(DEFAULT_TEMPLATES);
  /** 插入範本的選單 */
  let templatePickerOpen = $state(false);
  /** 命令面板（Ctrl+P，F-UI-8） */
  let paletteOpen = $state(false);
  /** 快捷鍵一覽（Ctrl+/，或狀態列右邊的鍵盤按鈕） */
  let shortcutsOpen = $state(false);
  let recentCommands = $state.raw<string[]>(prefs.recentCommands);
  $effect(() => {
    prefs.searchQuery = searchQuery;
  });

  /** 右側欄（反向連結、大綱，F-UI-9）：視窗太窄時先收起來（不改記住的設定） */
  let rightOpen = $state(prefs.rightOpen && window.innerWidth >= RIGHT_SIDEBAR_MIN_WINDOW);
  let rightWidth = $state(prefs.rightWidth);
  let rightTab = $state<RightTab>(prefs.rightTab);
  /** 大綱：目前這篇的標題，打字時跟著更新 */
  let outline = $state.raw<OutlineItem[]>([]);
  /** 屬性：目前這篇的 frontmatter（右側欄的屬性分頁，和大綱一起更新） */
  let properties = $state.raw<Properties | null>(null);
  let cursorPos = $state(0);
  let outlineTimer: ReturnType<typeof setTimeout> | null = null;
  /** 最新的索引（反向連結用）與連結解析 */
  let indexState = $state.raw<VaultIndexState | null>(null);
  let linkResolver = $state.raw<LinkIndex | null>(null);
  /** 未連結的提及：展開時才讀取全文（存在 IndexedDB 的筆記內容） */
  let unlinkedOpen = $state(false);
  let contents = $state.raw<Map<string, string> | null>(null);

  /** 目前這篇在索引中的檔案（新筆記建立之前沒有） */
  const currentFile = $derived(treeFiles.find((file) => file.id === fileId) ?? null);
  const linked = $derived(
    rightOpen && rightTab === 'backlinks' && indexState && linkResolver && currentFile
      ? linkedMentions(currentFile, indexState.files, indexState.metas, linkResolver)
      : [],
  );
  const unlinked = $derived(
    unlinkedOpen && contents && indexState && currentFile
      ? unlinkedMentions(currentFile, indexState.metas.get(currentFile.id)?.meta.aliases ?? [], indexState.files, contents, linkedLines(linked))
      : null,
  );
  /** 右側欄的反向連結要顯示什麼 */
  const backlinkView = $derived(
    vaultStatus === 'single' || vaultStatus === 'error'
      ? ({ kind: 'single' } as const)
      : vaultStatus !== 'ready' || !indexState
        ? ({ kind: 'loading', progress: indexProgress } as const)
        : ({ kind: 'ready', linked, unlinked: unlinkedOpen ? unlinked : null, indexing: indexProgress !== null } as const),
  );
  const activeHeading = $derived(activeOutlineIndex(outline, cursorPos));

  // 需要全文時（「未連結的提及」展開、或左側欄在搜尋分頁）才讀取筆記內容；索引更新後（過一下子）重新讀，結果跟著更新
  $effect(() => {
    const needed = (unlinkedOpen && rightOpen && rightTab === 'backlinks') || (sidebarOpen && leftTab === 'search');
    if (!needed || !vault) return;
    void indexState;
    const vaultId = vault.id;
    let cancelled = false;
    const timer = setTimeout(() => {
      indexStore
        .loadContents(vaultId)
        .then((loaded) => {
          if (!cancelled) contents = loaded;
        })
        .catch(() => {
          if (!cancelled) contents = new Map();
        });
    }, contents ? 800 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  /** vault 載入後才加上的編輯器功能：連結狀態、`[[` 自動完成 */
  const vaultCompartment = new Compartment();
  let vaultExtensions: Extension[] = [];
  /** 檔案在 .obsidian 設定資料夾裡：只能唯讀（鐵則 S-1） */
  let protectedFile = $state(false);
  /** vault 判定完成（含判定失敗）之前不寫入，避免在知道檔案是否在 .obsidian 裡之前就存檔 */
  let markVaultChecked: () => void = () => undefined;
  const vaultChecked = new Promise<void>((resolve) => (markVaultChecked = resolve));
  /**
   * 筆記快取（切換筆記時先顯示上次讀到的內容）：fromCache＝這次是從快取顯示的，還沒跟 Drive 核對；
   * 核對完成（或不是從快取來的）之前不存檔。另一個分頁是否正在編輯（tabs.ask，最多等 0.3 秒）也不擋顯示，
   * 改成存檔前等它回答
   */
  let fromCache = false;
  let cachedBytes: Uint8Array | null = null;
  let markCacheVerified: () => void = () => undefined;
  const cacheVerified = new Promise<void>((resolve) => (markCacheVerified = resolve));
  let markTabsChecked: () => void = () => undefined;
  const tabsChecked = new Promise<void>((resolve) => (markTabsChecked = resolve));
  /** 新筆記在 Drive 建立之前，草稿用這個代號存（建立後改用檔案 ID） */
  const newDraftId = untrack(() => (create ? newNoteDraftId(create) : ''));

  let phase = $state<'loading' | 'ready' | 'error'>('loading');
  let message = $state('');
  let session: Session | null = null;

  /** 開檔或上次存檔時 Drive 上的版本（衝突判定的基準，F-CONF-1） */
  let meta: FileMeta | null = null;
  let format = $state.raw<NoteFormat | null>(null);
  let baseText = '';
  let fileName = $state('');
  let readOnlyReason = $state<ReadOnlyReason | null>(null);
  let mixedLineEndings = $state(false);
  /** 手機標題列顯示的名稱：目前的分頁；只開 vault 時是 vault 名稱 */
  const activeTitle = $derived(shownTabs.find((tab) => tab.id === (fileId || NEW_TAB))?.title ?? (fileName || vault?.name || ''));
  /** 歡迎畫面的「最近開過」：最多 8 篇，還在 vault 裡的才列 */
  const recentFiles = $derived.by(() => {
    const byId = new Map(treeFiles.map((file) => [file.id, file]));
    return recentIds.flatMap((id) => byId.get(id) ?? []).slice(0, 8);
  });

  /**
   * 瀏覽器分頁的標題（F-UI-14）：「筆記名稱 - vault 名稱 - MD-Editor」，同時開很多分頁或 Alt+Tab 時分得出來；
   * 還沒存回 Drive 時前面加「●」，關分頁前一眼看得出來
   */
  $effect(() => {
    const unsaved = !browsing && status.kind !== 'saved';
    const parts = browsing ? [vault?.name, 'MD-Editor'] : [activeTitle, vault?.name, 'MD-Editor'];
    document.title = `${unsaved ? '● ' : ''}${parts.filter((part) => !!part).join(' - ')}`;
  });

  let view = $state.raw<EditorView | null>(null);
  let editorHost = $state<HTMLElement | null>(null);
  /** 手機開啟筆記時先用閱讀模式（F-UI-5，主題面板可以關掉） */
  let mobileReading = $state(prefs.mobileReading);
  /** 記住上次用的模式（F-ED-5）；手機開啟既有的筆記時改用閱讀模式（新筆記直接編輯） */
  let mode = $state<EditorMode>(untrack(() => (narrow && prefs.mobileReading && !create ? 'reading' : prefs.mode)));
  let charCount = $state(0);
  let status = $state<SaveStatus>({ kind: 'saved' });
  let lastSavedAt = $state<Date | null>(null);
  let resolving = $state(false);
  let resolveError = $state('');
  let autosave: Autosave | null = null;
  let drafts: DraftWriter | null = null;
  /** 開檔時找到的未上傳草稿怎麼處理（F-OFF-4） */
  let restore: RestoreDecision = { kind: 'none' };
  /** 還原的草稿是什麼時候的修改（提示列顯示） */
  let restoredAt = $state<Date | null>(null);
  /** 草稿能不能寫進這台電腦（瀏覽器禁止網站資料時不行），決定離線時的說明 */
  let draftOk = $state(true);
  let confirmDiscard = $state(false);
  let watch: RemoteWatch | null = null;
  /** 每次存檔加一：背景檢查期間如果存過檔，查到的結果可能是自己的寫入，要丟掉 */
  let saveCount = 0;
  /** 衝突對話框開著時，比對的兩個版本 */
  let compare = $state.raw<{ mine: string; remote: RemoteSnapshot } | null>(null);
  /**
   * 衝突時選了「保留 Drive 上的版本」：被換掉的「我的版本」先留在記憶體，
   * 右下角一直顯示「找回我的修改」，直到使用者找回或關閉（產品原則 4：編輯的內容永遠不會遺失）。
   */
  let rescued = $state<string | null>(null);
  /** 只開 vault 時的歡迎畫面（「跳到編輯區」移到這裡） */
  let welcome = $state<HTMLElement | null>(null);
  /** 短暫提示（不搶焦點，F-ED-6） */
  let notice = $state('');
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** 唯讀模式（F-SAVE-10）：所有筆記都只能瀏覽、不能寫入 */
  let readOnlyMode = $state(prefs.readOnly);
  /** 唯讀模式下開啟、但這台電腦上有還沒上傳的草稿（不還原，等關閉唯讀模式後處理） */
  let hiddenDraft = $state(false);
  let theme = $state<ThemePref>(prefs.theme);
  /** 主題面板（深淺色＋筆記／介面字體大小，F-THEME-5） */
  let themeMenuOpen = $state(false);
  let noteFontSize = $state(prefs.noteFontSize);
  /** 限制行寬（F-THEME-6）、格式工具列（電腦版）、專注模式（F-UI-15） */
  let readableWidth = $state(prefs.readableWidth);
  let toolbarVisible = $state(prefs.toolbarVisible);
  /** 格式工具列的按鈕順序與顯示（F-ED-11）：電腦版、手機版各一份；對話框裡改了，工具列馬上跟著變 */
  let toolbarLayouts = $state.raw<Record<ToolbarDevice, ToolbarLayout>>({
    desktop: prefs.toolbarLayout('desktop'),
    mobile: prefs.toolbarLayout('mobile'),
  });
  let toolbarCustomizerOpen = $state(false);
  let focusMode = $state(prefs.focusMode);
  /** 選取範圍的字數（狀態列，F-UI-14）；沒有選取時是 0 */
  let selectionCount = $state(0);
  /** 正在把檔案拖進視窗（顯示「放開以插入」的提示） */
  let draggingFiles = $state(false);
  let dragDepth = 0;
  let uiFontSize = $state(prefs.uiFontSize);
  /** 這篇筆記正在另一個分頁編輯（規格書 6.8）：opened＝開檔時就已經在編輯，taken＝後來改在那邊編輯 */
  let otherTab = $state<'opened' | 'taken' | null>(null);
  /** 已登出並清除本機資料、即將離開：不再警告「還有未存的修改」（使用者已經確認過） */
  let leaving = false;
  /** 不能編輯：檔案本身只能唯讀、唯讀模式、另一個分頁正在編輯 */
  const locked = $derived(readOnlyReason !== null || readOnlyMode || otherTab !== null || protectedFile);
  const tabs = new TabCoordinator(untrack(() => open.fileId), {
    onTakenOver: () => {
      // 先把還沒存回的修改存好，再改成唯讀：存檔前會檢查 otherTab，所以要等存完才標記（先標記會被擋下、修改留在本機）
      void (async () => {
        await Promise.all([autosave?.saveNow(), drafts?.flush()]);
        otherTab = 'taken';
      })();
    },
  });

  const VAULT_HINT: Record<typeof vaultStatus, string> = {
    loading: t('正在往上層資料夾尋找 .obsidian，判定這篇筆記所屬的 vault'),
    files: t('正在讀取 vault 的檔案清單；讀完後才能用 [[ 自動完成與 Ctrl＋點擊開啟連結'),
    ready: t('這篇筆記所屬的 Obsidian vault'),
    single:
      t('找不到 .obsidian 資料夾，以單檔模式開啟：可以編輯與儲存，但不能用 [[ 自動完成與開啟筆記連結。按「指定 vault…」可以手動選擇這篇筆記所屬的 vault。'),
    error: t('判定 vault 或讀取檔案清單失敗，請重新整理頁面再試'),
  };

  const THEMES: Record<ThemePref, { next: ThemePref; label: string; name: string }> = {
    system: { next: 'light', label: t('主題：跟隨系統'), name: t('跟隨系統') },
    light: { next: 'dark', label: t('主題：淺色'), name: t('淺色') },
    dark: { next: 'system', label: t('主題：深色'), name: t('深色') },
  };

  interface RemoteSnapshot {
    meta: FileMeta;
    text: string;
    format: NoteFormat;
    mixedLineEndings: boolean;
  }

  const drive = $derived(
    new DriveClient(() => session?.token ?? '', open.resourceKey ? { [open.fileId]: open.resourceKey } : {}),
  );

  const READ_ONLY_TEXT: Record<ReadOnlyReason, string> = {
    binary: t('這個檔案看起來是二進位檔，只能唯讀開啟。'),
    'invalid-utf8': t('這個檔案不是 UTF-8 編碼，存檔可能損壞內容，只能唯讀開啟。'),
  };

  onMount(() => {
    session = initialSession;
    void load();
    // 視窗寬度跨過窄螢幕的界線（轉向、拉窗）：變窄時先收起抽屜，變寬時恢復電腦版記住的左側欄開關
    const narrowQuery = window.matchMedia(NARROW_QUERY);
    const onNarrowChange = () => syncNarrow();
    narrowQuery.addEventListener('change', onNarrowChange);
    // 手機的螢幕鍵盤：版面高度跟著「實際看得到的畫面」，工具列才會貼在鍵盤上方（見 mobile.ts）
    const stopViewport = trackVisualViewport(keepCursorVisible);
    return () => {
      narrowQuery.removeEventListener('change', onNarrowChange);
      stopViewport();
      document.title = 'MD-Editor';
      autosave?.dispose();
      tabs.dispose();
      // 圖片的 blob URL：每次切換筆記都會換一個新的編輯器，不釋放的話圖片會一直佔著記憶體
      for (const url of imageUrls.values()) void url.then((value) => URL.revokeObjectURL(value), () => undefined);
      imageUrls.clear();
      vaultIndex?.stop();
      disposeParser();
    };
  });

  async function load() {
    // 只開 vault、新筆記：沒有快取要核對，也不用問其他分頁（存檔流程不必等）
    if (browsing || create) {
      markCacheVerified();
      markTabsChecked();
    }
    if (browsing) {
      // 只開 vault（F-OPEN-10）：沒有筆記要讀，直接讀 vault 的檔案清單
      phase = 'ready';
      void setupVault();
      return;
    }
    if (create) {
      fileName = create.name;
      format = { bom: false, lineEnding: '\n' };
      baseText = '';
      // 上次打了內容、但還沒在 Drive 建立（離線、同名檔案擋下、分頁被關掉）的新筆記
      const draft = await draftStore.get(newDraftId).catch((): Draft | undefined => {
        draftOk = false;
        return undefined;
      });
      if (draft?.text) {
        if (readOnlyMode) hiddenDraft = true;
        else {
          restore = { kind: 'restore', draft };
          restoredAt = new Date(draft.updatedAt);
          charCount = countChars(draft.text);
        }
      }
      phase = 'ready';
      void setupVault();
      return;
    }
    try {
      // 本機草稿、筆記快取一起讀；「另一個分頁是否正在編輯」也同時開始問（規格書 6.6）
      const elsewhere = tabs.ask();
      const [draft, cached] = await Promise.all([
        draftStore.get(fileId).catch((): Draft | undefined => {
          draftOk = false;
          return undefined;
        }),
        noteCache.get(fileId),
      ]);
      let fileMeta: FileMeta;
      let bytes: Uint8Array;
      let editingElsewhere = false;
      if (cached && !draft) {
        // 有快取、沒有本機草稿：先顯示快取（不用等 Drive 下載），編輯器建好後在背景跟 Drive 核對（verifyCached）。
        // 有草稿時不用快取：要不要還原草稿得和 Drive 上目前的版本比，快取可能是舊的
        fileMeta = cached.meta;
        bytes = cached.bytes;
        fromCache = true;
        cachedBytes = cached.bytes;
        void elsewhere.then((other) => {
          if (other && otherTab === null) otherTab = 'opened';
          markTabsChecked();
        });
      } else {
        // 中繼資料與內容並行讀取，讀到就存進快取
        [fileMeta, bytes, editingElsewhere] = await Promise.all([drive.getMetadata(fileId), drive.download(fileId), elsewhere]);
        if (editingElsewhere) otherTab = 'opened';
        markTabsChecked();
        markCacheVerified();
        noteCache.put({ meta: fileMeta, bytes });
      }
      const decoded = decodeNote(bytes);
      meta = fileMeta;
      fileName = fileMeta.name;
      if (decoded.editable) {
        format = decoded.format;
        mixedLineEndings = decoded.mixedLineEndings;
        baseText = decoded.text;
        // 另一個分頁正在編輯時，草稿屬於那個分頁，這裡不動它
        restore = editingElsewhere ? { kind: 'none' } : decideRestore(draft, { text: decoded.text, md5: fileMeta.md5Checksum });
        if (restore.kind === 'stale') void draftStore.delete(fileId).catch(() => undefined);
        if ((restore.kind === 'restore' || restore.kind === 'conflict') && readOnlyMode) {
          // 唯讀模式不能存回，也不能捨棄：草稿留著，顯示 Drive 上的版本
          hiddenDraft = true;
          restore = { kind: 'none' };
        }
        if (restore.kind === 'restore' || restore.kind === 'conflict') restoredAt = new Date(restore.draft.updatedAt);
      } else {
        readOnlyReason = decoded.reason;
      }
      charCount = countChars(baseText);
      phase = 'ready';
      void setupVault();
    } catch (error) {
      phase = 'error';
      message = t('無法讀取這個檔案：{0}', errorText(error));
    }
  }

  // 筆記載入後建立編輯器與自動儲存（只建立一次；存檔不會重建，游標與復原記錄都保留）
  $effect(() => {
    if (!editorHost || phase !== 'ready' || browsing) return;
    const initial = untrack(() => ({ text: baseText, readOnly: readOnlyReason !== null }));
    const restored = restore.kind === 'restore' || restore.kind === 'conflict' ? restore.draft.text : null;
    // 新筆記建立後 fileId 會改變，編輯器不能因此重建（游標與復原記錄要保留）
    const writer = new DraftWriter(draftStore, () => fileId || newDraftId, {
      make: (text) => ({
        fileId: fileId || newDraftId,
        ...(!fileId && create ? { newNote: create } : {}),
        name: fileName,
        userId: open.userId,
        resourceKey: open.resourceKey,
        text,
        baseText,
        baseMd5: meta?.md5Checksum ?? null,
        updatedAt: Date.now(),
      }),
      onResult: (ok) => (draftOk = ok),
    });
    const saver = new Autosave(initial.text, {
      save: performSave,
      onStatus: (next) => {
        status = next;
        // 已經存回 Drive（或修改都復原了）：刪除草稿（F-OFF-7）
        if (next.kind === 'saved') void writer.clear();
      },
    });
    const editor = createEditor({
      parent: editorHost,
      text: restored ?? initial.text,
      mode: untrack(() => mode),
      readOnly: untrack(() => locked),
      onChange: (value) => {
        charCount = countChars(value);
        if (initial.readOnly) return;
        writer.schedule(value);
        saver.edit(value);
      },
      onComposing: (value) => saver.setComposing(value),
      onSave: () => saver.saveNow(),
      onToggleMode: toggleMode,
      onToggleReading: toggleReading,
      onOpenLink: openLink,
      onPasteFiles: pasteFiles,
      onOpenTag: (tag) => {
        if (!vault) {
          showNotice(t('單檔模式：這篇筆記不在 Obsidian vault 裡，沒辦法搜尋標籤'));
          return;
        }
        searchQuery = `tag:#${tag}`;
        openSearch();
      },
      extensions: [
        vaultCompartment.of(vaultExtensions),
        // 大綱：內容改變時（停 250ms 後）重新取出標題；游標移動時更新反白的標題
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            scheduleOutline(update.view);
            // 上傳中的附件：要插入的位置跟著使用者的修改位移
            for (const point of insertPoints) point.pos = update.changes.mapPos(point.pos, 1);
          }
          if (update.docChanged || update.selectionSet) cursorPos = update.state.selection.main.head;
          if (update.focusChanged) editing = update.view.hasFocus;
          if (update.docChanged || update.selectionSet) selectionCount = selectedChars(update.state.doc, update.state.selection.ranges);
        }),
      ],
    });
    autosave = saver;
    drafts = writer;
    view = editor;
    const watcher = initial.readOnly ? null : new RemoteWatch({ check: checkRemote });
    watcher?.start();
    watch = watcher;
    // 從快取顯示的：馬上在背景跟 Drive 核對
    if (fromCache) void verifyCached();
    if (restored !== null) {
      charCount = countChars(restored);
      saver.restore(restored, restore.kind === 'conflict' ? 'conflict' : 'draft');
    }
    // 觸控裝置不主動把游標放進筆記：一放進去就會彈出螢幕鍵盤、擋住半個畫面（新筆記例外，就是要打字）
    if (!touch || create) editor.focus();
    outline = outlineOf(editor.state);
    properties = frontmatterOf(editor.state.doc.toString())?.properties ?? null;
    const stopJump = jump ? jumpOnOpen(editor, jump) : () => {};
    // 切回分頁：還原上次的游標與捲動位置（有指定跳轉時以跳轉為準）。
    // 用 untrack 讀 fileId：否則它會變成這個 effect 的依賴，新筆記建立（fileId 從空白變成檔案 ID）時整個編輯器被重建
    const saved = untrack(() => (!jump && fileId && restored === null ? prefs.tabView(fileId) : null));
    if (saved) {
      editor.dispatch({ selection: { anchor: Math.min(saved.pos, editor.state.doc.length) } });
      requestAnimationFrame(() => (editor.scrollDOM.scrollTop = saved.scroll));
    }
    return () => {
      stopJump();
      watcher?.stop();
      void writer.flush();
      saver.dispose();
      editor.destroy();
      view = null;
    };
  });

  /** 實際寫入 Drive：存檔前安全檢查（F-SAVE-9）→ 原地更新（F-SAVE-7） */
  async function performSave(text: string, { confirmed }: { confirmed: boolean }): Promise<SaveOutcome> {
    if (!meta && create && format) return createNote(text, create, format);
    if (!meta || !format) return { kind: 'error', message: t('這個檔案不能存檔') };
    await vaultChecked;
    // 從快取顯示的筆記：跟 Drive 核對完才存（核對時發現 Drive 上較新，會改成請使用者比對）
    await Promise.all([cacheVerified, tabsChecked]);
    if (protectedFile || readOnlyMode) return { kind: 'blocked', message: t('這個檔案目前是唯讀，不會寫入 Drive。') };
    if (otherTab !== null) return { kind: 'blocked', message: t('這篇筆記正在另一個分頁編輯，這裡不會寫入 Drive。') };
    saveCount++;
    try {
      const remote = await drive.getMetadata(fileId);
      const guard = checkBeforeSave({
        loaded: true,
        editable: true,
        baseText,
        text,
        baseMd5: meta.md5Checksum,
        remoteMd5: remote.md5Checksum,
        confirmed,
      });
      switch (guard.action) {
        case 'skip':
          return { kind: 'unchanged' };
        case 'confirm':
          return { kind: 'confirm', reason: guard.reason, removedRatio: guard.removedRatio };
        case 'block':
          if (guard.reason === 'remote-changed') return { kind: 'conflict' };
          // 無法向 Drive 確認版本：當成暫時的錯誤，自動重試
          if (guard.reason === 'unverifiable') return { kind: 'error', message: t('無法向 Drive 確認檔案版本') };
          return { kind: 'error', message: t('這個檔案目前不能存檔') };
        case 'write': {
          const sizeBefore = meta.size;
          const encoded = encodeNote(text, format);
          meta = await drive.updateContent(fileId, encoded, meta.mimeType);
          // 存回的內容就是 Drive 上的最新版本：更新快取，下次切回來不用重新下載
          noteCache.put({ meta, bytes: encoded });
          logWrite('update', meta, vault?.filePath ?? meta.name, sizeBefore);
          baseText = text;
          lastSavedAt = new Date();
          // 存檔期間又有新修改時，草稿改記新的基準版本（沒有新修改時，草稿會在狀態變成「已儲存」時刪除）
          if (view) drafts?.schedule(view.state.doc.toString());
          return { kind: 'saved' };
        }
      }
    } catch (error) {
      if (error instanceof DriveError && error.status === 401) return { kind: 'unauthorized' };
      if (!navigator.onLine || error instanceof TypeError) return { kind: 'offline' };
      return { kind: 'error', message: errorText(error) };
    }
  }

  /**
   * 第一次存檔時才在 Drive 建立新筆記（F-LINK-3）：先再檢查一次檔名與同名檔案（S-17～S-20），
   * 有問題就不建立、暫停自動儲存，打的內容留在畫面上。
   */
  async function createNote(text: string, note: NewNote, noteFormat: NoteFormat): Promise<SaveOutcome> {
    try {
      const problem = checkFileName(note.name);
      if (problem) return { kind: 'blocked', message: t('{0}，新筆記沒有建立。', describeProblem(problem)) };
      // 新筆記的資料夾來自網址（可能被改過、或草稿留下的舊位置）：建立前直接向 Drive 確認
      // 在這個 vault 裡、不是 .obsidian 或隱藏資料夾、沒有同名資料夾（鐵則 S-1、S-18）
      const place = await verifyNoteFolder(drive, note.folderId, { vaultId: note.vaultId, manualRoots: new Set(prefs.manualVaults()) });
      if (!place.ok) return { kind: 'blocked', message: t('{0}，新筆記沒有建立。', place.message) };
      if (place.folderPath.normalize('NFC') !== note.folderPath.normalize('NFC')) {
        // 資料夾在這之後被改名或移動過：路徑不對，連結與分頁都會指錯地方
        return { kind: 'blocked', message: t('資料夾的位置已經變成「{0}」，新筆記沒有建立；請重新從檔案樹建立。', place.folderPath || t('根目錄')) };
      }
      const siblings = await drive.listChildren(note.folderId);
      const duplicate = findDuplicate(note.name, siblings.map((file) => file.name));
      if (duplicate) {
        const message = describeProblem({ kind: 'duplicate', existing: duplicate });
        return { kind: 'blocked', message: t('{0}，新筆記沒有建立；你打的內容還在這裡，可以複製後到那篇筆記貼上。', message) };
      }
      saveCount++;
      meta = await drive.createFile(note.name, note.folderId, encodeNote(text, noteFormat), 'text/markdown');
      logWrite('create-note', meta, note.folderPath ? `${note.folderPath}/${note.name}` : note.name, null);
      fileId = meta.id;
      baseText = text;
      lastSavedAt = new Date();
      if (vault) rememberTab(vault.id, { id: meta.id, title: stripMd(meta.name), path: vault.filePath });
      // 建立好了：之後的草稿改用檔案 ID，刪掉新筆記代號的草稿
      void drafts?.forget(newDraftId);
      if (view && view.state.doc.toString() !== text) drafts?.schedule(view.state.doc.toString());
      replaceUrl();
      return { kind: 'saved' };
    } catch (error) {
      if (error instanceof DriveError && error.status === 401) return { kind: 'unauthorized' };
      if (!navigator.onLine || error instanceof TypeError) return { kind: 'offline' };
      return { kind: 'error', message: errorText(error) };
    }
  }

  /** 判定 vault、讀取 Obsidian 設定與檔案清單（背景進行，不影響編輯） */
  async function setupVault() {
    try {
      let info: VaultInfo | null;
      if (browsing && browse) {
        const name = vaultHint?.vaultId === browse ? vaultHint.vaultName : (await drive.getMetadata(browse)).name;
        info = { id: browse, name, filePath: '' };
      } else if (create) {
        const name = vaultHint?.vaultId === create.vaultId ? vaultHint.vaultName : (await drive.getMetadata(create.vaultId)).name;
        info = { id: create.vaultId, name, filePath: create.folderPath ? `${create.folderPath}/${create.name}` : create.name };
      } else if (vaultHint && meta) {
        // 從檔案樹或快速切換開的：vault 與路徑來自索引（索引不含隱藏資料夾，所以不會是 .obsidian 裡的檔案）
        info = { id: vaultHint.vaultId, name: vaultHint.vaultName, filePath: vaultHint.filePath };
      } else {
        // 往上找 .obsidian；使用者手動指定過的 vault（沒有 .obsidian 的資料夾，F-VAULT-4）也算
        info = meta ? await findVault(drive, meta, new Set(prefs.manualVaults())) : null;
      }
      vault = info;
      protectedFile = info !== null && isProtectedPath(info.filePath);
      markVaultChecked();
      replaceUrl();
      if (!info) {
        vaultStatus = 'single';
        return;
      }
      vaultStatus = 'files';
      recentVaults = [{ id: info.id, name: info.name }, ...prefs.recentVaults().filter((item) => item.id !== info.id)].slice(0, 20);
      prefs.setRecentVaults(recentVaults);
      noteTabs = prefs.openTabs(info.id);
      if (fileId) rememberTab(info.id, { id: fileId, title: stripMd(fileName), path: info.filePath });
      expanded = new Set([...prefs.expandedFolders(info.id), ...ancestorsOf(info.filePath)]);
      if (fileId) {
        recentIds = pushRecent(prefs.recentFiles(info.id), fileId);
        prefs.setRecentFiles(info.id, recentIds);
      } else {
        recentIds = prefs.recentFiles(info.id);
      }
      // 檔案清單改用 vault 索引：本機有索引時立刻可用，再背景用 Drive 變更記錄更新（規格書 6.5）
      const parser = createWorkerParser();
      disposeParser = parser.dispose;
      const index = new VaultIndex({
        drive,
        store: indexStore,
        parse: parser.parse,
        vaultId: info.id,
        priorityId: fileId || null,
        onChange: applyIndex,
        onProgress: (progress) => (indexProgress = progress),
      });
      vaultIndex = index;
      const [loadedSettings, plugins] = await Promise.all([loadSettings(drive, info.id), loadPluginSettings(drive, info.id), index.open()]);
      dailySettings = plugins.daily;
      templateSettings = plugins.templates;
      settings = loadedSettings;
      vaultStatus = 'ready';
      void refreshBookmarks();
      applyIndex(index.state);
      applyVaultExtensions();
    } catch (error) {
      // 往上找 vault 時查詢失敗：不能當成單檔模式（可能是 .obsidian 裡的檔案）；已經走過 .obsidian 就鎖成唯讀（S-1）
      if (error instanceof VaultLookupError) {
        if (error.insideObsidian) protectedFile = true;
        vaultStatus = 'error';
      } else {
        vaultStatus = vault ? 'error' : 'single';
      }
    } finally {
      markVaultChecked();
    }
  }

  /**
   * 索引有更新：換上新的檔案清單與別名。檔名、路徑都沒變（只是多解析了幾篇筆記）時，
   * 不重設編輯器的連結功能，避免每一批解析完畫面都重畫一次。
   */
  function applyIndex(state: VaultIndexState) {
    if (vaultStatus !== 'ready' && vaultStatus !== 'files') return;
    indexState = state;
    const byId = new Map(state.files.map((file) => [file.id, file]));
    aliasEntries = [...state.metas].flatMap(([id, { meta }]) => {
      const file = byId.get(id);
      return file ? meta.aliases.map((alias) => ({ file, alias })) : [];
    });
    // 檔案與資料夾都算（新增的空資料夾也要出現在檔案樹）
    const signature = `${state.files.map((file) => `${file.id}:${file.path}`).join('|')}#${[...state.folders.keys()].join('|')}`;
    if (signature === filesSignature && linkIndex) return;
    filesSignature = signature;
    listing = { files: state.files, folders: state.folders, duplicateFolders: state.duplicateFolders };
    treeFiles = state.files;
    treeFolders = state.folders;
    linkIndex = new LinkIndex(state.files);
    linkResolver = linkIndex;
    // 設定讀完（vaultStatus 變成 ready）才開放開啟連結與自動完成，避免用錯新筆記位置等設定
    if (vaultStatus === 'ready') applyVaultExtensions();
  }

  /** 連結狀態（未建立的筆記淡色顯示）與 `[[` 自動完成 */
  function applyVaultExtensions() {
    const index = linkIndex;
    const info = vault;
    if (!index || !info) return;
    const cache = new Map<string, 'resolved' | 'unresolved'>();
    vaultExtensions = [
      linkStatus.of((target) => {
        if (target.path === '') return 'resolved';
        let status = cache.get(target.path);
        if (!status) {
          status = index.resolve(target.path, info.filePath).file ? 'resolved' : 'unresolved';
          cache.set(target.path, status);
        }
        return status;
      }),
      wikiLinkCompletion(() => ({ files: index.files, fromPath: info.filePath, settings, aliases: aliasEntries })),
      embedSource.of({
        resolve: (target, markdown) => {
          if (target.path === '') return null;
          const file = index.resolve(target.path, info.filePath, markdown).file;
          return file ? { id: file.id, name: file.name, path: file.path, kind: embedKindOf(file.name) } : null;
        },
        image: loadImage,
        note: loadEmbeddedNote,
        open: (file, target, newTab) => {
          const vaultFile = index.files.find((item) => item.id === file.id);
          if (!vaultFile) return;
          void openFile(vaultFile, newTab, target.heading || target.block ? { heading: target.heading, block: target.block } : null);
        },
      }),
    ];
    view?.dispatch({ effects: vaultCompartment.reconfigure(vaultExtensions) });
  }

  /**
   * 開檔時捲到連結指定的標題或區塊（`[[筆記#標題]]` 在新分頁開啟，F-LINK-2）。
   * Ctrl＋點擊開的新分頁常在背景、還沒畫出畫面，捲動可能落空；
   * 所以分頁切到前景、以及版面穩定後（下一個畫面），只要游標還停在標題上（使用者沒動過），就再捲一次。
   * 回傳停止監聽的函式（關閉編輯器時呼叫）。
   */
  function jumpOnOpen(editor: EditorView, target: Jump): () => void {
    if (!jumpToAnchor(editor, target)) {
      showNotice(t('找不到「{0}」', target.heading ?? `^${target.block}`));
      return () => {};
    }
    const pos = editor.state.selection.main.head;
    const again = () => {
      const selection = editor.state.selection.main;
      if (view !== editor || !selection.empty || selection.head !== pos) return;
      editor.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 48 }) });
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisible);
      requestAnimationFrame(again);
    };
    if (document.visibilityState === 'visible') requestAnimationFrame(again);
    else document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }

  /** 網址換成 /v/<vaultId>/f/<fileId>，重新整理或加入書籤都能回到同一篇（F-OPEN-7） */
  function replaceUrl() {
    if (!fileId) {
      // 只開 vault：網址是 /v/<vaultId>，重新整理或加入書籤都回到這個 vault（F-OPEN-10）
      if (browsing && vault) {
        const hint: VaultHint = { vaultId: vault.id, vaultName: vault.name, filePath: '' };
        history.replaceState(hint, '', vaultUrl(vault.id, open.userId));
      }
      return;
    }
    // 瀏覽紀錄同時記下 vault 資訊（App.svelte）：之後按上一頁回到這篇時，不用再往上找 vault
    const hint: VaultHint | null = vault ? { vaultId: vault.id, vaultName: vault.name, filePath: vault.filePath } : null;
    history.replaceState(hint, '', noteUrl({ vaultId: vault?.id ?? null, fileId, userId: open.userId, resourceKey: open.resourceKey }));
  }

  /**
   * Ctrl＋點擊筆記連結（F-LINK-2、F-LINK-3）：同一篇的標題直接捲動；其他筆記在新分頁開啟；
   * 附件在新分頁用 Drive 檢視；未建立的筆記開一個新筆記分頁，開始輸入才建立檔案。
   */
  function openLink(link: Extract<LinkAt, { kind: 'note' }>) {
    const { target } = link;
    if (target.path === '') {
      if (view && !jumpToAnchor(view, target)) showNotice(t('找不到「{0}」', target.heading ?? `^${target.block}`));
      return;
    }
    if (!vault || !listing || !linkIndex || vaultStatus !== 'ready') {
      showNotice(
        vaultStatus === 'single'
          ? t('單檔模式：這篇筆記不在 Obsidian vault 裡，無法開啟筆記連結')
          : vaultStatus === 'error'
            ? t('判定 vault 或讀取檔案清單失敗，請重新整理頁面再試')
            : t('正在讀取 vault 的檔案清單，請稍候再試'),
      );
      return;
    }
    const found = linkIndex.resolve(target.path, vault.filePath, link.markdown);
    if (found.file) {
      // 筆記在 App 內開一個新分頁（F-UI-7，比照 Obsidian 的 Ctrl＋點擊）；附件在新的瀏覽器分頁用 Drive 檢視
      void openFile(found.file, true, target.heading || target.block ? { heading: target.heading, block: target.block } : null);
      return;
    }
    if (link.embed || /\.(?!md$)[^./]+$/i.test(target.path)) {
      showNotice(t('找不到「{0}」', target.path));
      return;
    }
    const plan = planNewNote(target.path, vault.filePath, settings, listing);
    if (!plan.ok) {
      showNotice(t('無法建立新筆記：{0}', plan.message));
      return;
    }
    void openNewNote({ vaultId: vault.id, name: plan.name, folderId: plan.folderId, folderPath: plan.folderPath });
  }

  /** Drive 上的新版本不是 UTF-8 文字（例如被別的工具存成 Big5）：這裡不能載入，也不能覆蓋 */
  class RemoteNotTextError extends Error {
    readonly md5: string | null;
    constructor(md5: string | null) {
      super(t('Drive 上的版本無法以文字開啟（可能被別的工具改成其他編碼）'));
      this.md5 = md5;
    }
  }

  /** 已經知道無法開啟的遠端版本（內容雜湊）：背景檢查不用每 30 秒重新下載一次 */
  let unreadableRemote: string | null = null;

  /** 下載 Drive 上目前的版本 */
  async function fetchRemote(): Promise<RemoteSnapshot> {
    const [remote, bytes] = await Promise.all([drive.getMetadata(fileId), drive.download(fileId)]);
    const decoded = decodeNote(bytes);
    if (!decoded.editable) throw new RemoteNotTextError(remote.md5Checksum ?? null);
    noteCache.put({ meta: remote, bytes });
    return { meta: remote, text: decoded.text, format: decoded.format, mixedLineEndings: decoded.mixedLineEndings };
  }

  /** 以 Drive 上的這個版本作為新的基準 */
  function setBase(remote: RemoteSnapshot) {
    meta = remote.meta;
    format = remote.format;
    mixedLineEndings = remote.mixedLineEndings;
    baseText = remote.text;
  }

  /**
   * 背景檢查 Drive 上的版本（F-CONF-3）：
   * - 被別的裝置改過、這裡沒有未存的修改 → 自動載入新版本，游標盡量留在原處，顯示短暫提示（F-CONF-4）
   * - 被改過、這裡也有未存的修改 → 暫停自動儲存，提示列請使用者比對（F-CONF-5）
   */
  async function checkRemote() {
    const saver = autosave;
    const editor = view;
    const base = meta;
    if (!saver || !editor || !base || !format || saver.isSaving) return;
    if (status.kind !== 'saved' && status.kind !== 'saving' && status.kind !== 'offline' && status.kind !== 'retrying') return;
    const count = saveCount;
    const stillValid = () => meta === base && saveCount === count && !saver.isSaving;

    const remote = await drive.getMetadata(fileId);
    if (!stillValid() || compareRemote(base, remote) !== 'changed') return;
    // 這個版本已經知道無法開啟：不再下載（存檔前的檢查一樣會擋下，不會覆蓋它）
    if (remote.md5Checksum && remote.md5Checksum === unreadableRemote) return;
    if (!saver.isIdle || editor.composing) {
      saver.conflict();
      return;
    }
    let snapshot: RemoteSnapshot;
    try {
      snapshot = await fetchRemote();
    } catch (error) {
      if (error instanceof RemoteNotTextError) {
        unreadableRemote = error.md5;
        showNotice(t('Drive 上這篇被別的裝置改過，但新版本不是 UTF-8 文字，無法在這裡載入；請在 Obsidian 確認。這裡不會覆蓋它。'), 15000);
        return;
      }
      throw error;
    }
    // 下載期間開始打字或存檔了：這次先不動，下次檢查會再判斷
    if (!stillValid() || !saver.isIdle || editor.composing) return;
    setBase(snapshot);
    saver.rebase(snapshot.text);
    replaceDocument(editor, snapshot.text, { addToHistory: false });
    showNotice(t('已載入其他裝置在 {0} 的修改', formatTime(new Date(snapshot.meta.modifiedTime ?? Date.now()))));
  }

  /**
   * 從快取顯示的筆記：在背景跟 Drive 核對內容雜湊（只讀中繼資料，很快）。
   * - 一樣：換上最新的中繼資料（檔名可能改過），之後照常存檔
   * - Drive 上較新、這裡還沒打字：下載新版本換上，顯示短暫提示
   * - Drive 上較新、這裡已經打了字：不覆蓋，改成請使用者比對（和平常的衝突流程一樣，F-CONF-5）
   * 離線等讀不到的情況：先放行，存檔前的安全檢查（S-12）還是會比對 Drive 上的版本
   */
  async function verifyCached() {
    const base = meta;
    try {
      const fresh = await drive.getMetadata(fileId);
      if (meta !== base) return;
      if ((fresh.md5Checksum ?? '') === (base?.md5Checksum ?? '')) {
        meta = fresh;
        fileName = fresh.name;
        if (cachedBytes) noteCache.put({ meta: fresh, bytes: cachedBytes });
        return;
      }
      const saver = autosave;
      const editor = view;
      if (!saver || !editor || !format) return;
      if (!saver.isIdle || saver.hasUnsavedChanges || editor.composing) {
        saver.conflict();
        return;
      }
      const snapshot = await fetchRemote();
      if (meta !== base) return;
      if (!saver.isIdle || saver.hasUnsavedChanges || editor.composing) {
        saver.conflict();
        return;
      }
      setBase(snapshot);
      fileName = snapshot.meta.name;
      saver.rebase(snapshot.text);
      replaceDocument(editor, snapshot.text, { addToHistory: false });
      showNotice(t('已換成 Drive 上的最新版本'));
    } catch {
      // 讀不到 Drive（離線等）：保留快取的內容
    } finally {
      fromCache = false;
      markCacheVerified();
    }
  }

  /** 回首頁：先存回 Drive（存不好就不離開，和換筆記一樣），再換到首頁（不重新載入，登入狀態沿用） */
  async function goHome() {
    await leaveThen(() => navigate('/'));
  }

  /**
   * 離開這篇（換筆記、回首頁、切換 vault）的共同流程：同時只跑一次 → 先存回 Drive（存不好就不離開）→
   * 記下游標與捲動位置（切回來時還原）→ 執行 go。有離開時回傳 true。
   */
  async function leaveThen(go: () => void): Promise<boolean> {
    if (switching) return false;
    switching = true;
    const ok = await leaveCurrent();
    switching = false;
    if (!ok) return false;
    if (view && fileId) prefs.setTabView(fileId, { pos: view.state.selection.main.head, scroll: view.scrollDOM.scrollTop });
    go();
    return true;
  }

  /** 換介面語言前先存回 Drive（換語言會重新載入頁面）；存不好就不換，leaveCurrent 會說明原因 */
  async function changeLanguage(): Promise<boolean> {
    return leaveThen(() => undefined);
  }

  /** 「跳到編輯區」：有筆記就把焦點放進編輯器，只開 vault 時放到歡迎畫面 */
  function focusMain() {
    if (view) view.focus();
    else welcome?.focus();
  }

  /** 短暫提示停留 8 秒（「已載入其他裝置的修改」這類訊息要來得及看）；滑鼠停在上面時不消失 */
  function showNotice(text: string, ms = 8000) {
    notice = text;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ''), ms);
  }

  function holdNotice() {
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = null;
  }

  /** 打開衝突對話框：下載 Drive 上目前的版本來比對（F-CONF-6） */
  async function openCompare() {
    await resolve(async () => {
      const remote = await fetchRemote();
      compare = { mine: view?.state.doc.toString() ?? '', remote };
    });
  }

  /**
   * 衝突：保留我的版本，覆蓋 Drive 上「使用者比對過的那個版本」（F-CONF-9：被覆蓋的版本可從 Drive 版本記錄找回）。
   * 如果比對之後 Drive 又被改過，存檔前的檢查會再次判定為衝突，不會覆蓋沒看過的內容。
   */
  function keepMine() {
    const current = compare;
    if (!current || !meta) return;
    meta = { ...meta, md5Checksum: current.remote.meta.md5Checksum, version: current.remote.meta.version };
    baseText = current.remote.text;
    finishConflict();
    // 自動儲存的基準也換成比對過的遠端版本：就算畫面內容剛好等於衝突前的版本，也會存回 Drive
    autosave?.resume(current.remote.text);
  }

  /** 衝突：改用 Drive 上的版本，捨棄我的修改 */
  function takeCompared() {
    const current = compare;
    if (!current) return;
    rescued = current.mine;
    useRemote(current.remote);
    finishConflict();
  }

  /** 找回被「保留 Drive 上的版本」換掉的修改：放回編輯器，照常自動存回 Drive（等於改選「保留我的版本」） */
  function restoreRescued() {
    const text = rescued;
    if (text === null || !view) return;
    rescued = null;
    replaceDocument(view, text);
    view.focus();
    showNotice(t('已找回你的修改，會照常存回 Drive'));
  }

  /** 衝突：使用手動合併的結果，存回 Drive */
  function useMerged(text: string) {
    const current = compare;
    if (!current) return;
    setBase(current.remote);
    if (view) replaceDocument(view, text);
    finishConflict();
    autosave?.resume(current.remote.text);
  }

  function finishConflict() {
    compare = null;
    restoredAt = null;
    resolveError = '';
    view?.focus();
  }

  function useRemote(remote: RemoteSnapshot) {
    setBase(remote);
    if (view) replaceDocument(view, remote.text);
    autosave?.resume(remote.text);
    restoredAt = null;
    confirmDiscard = false;
  }

  /** 捨棄還原的草稿：改用 Drive 上目前的版本 */
  async function takeRemote() {
    await resolve(async () => useRemote(await fetchRemote()));
  }

  /** 還原的草稿：存回 Drive（存檔前一樣會檢查衝突） */
  function uploadDraft() {
    restoredAt = null;
    autosave?.resume();
  }

  /** 還原的草稿：捨棄這些修改，改用 Drive 上的版本（按兩次確認，避免誤按） */
  function discardDraft() {
    if (!confirmDiscard) {
      confirmDiscard = true;
      return;
    }
    if (!fileId) {
      // 還沒建立的新筆記：清空內容，不在 Drive 建立
      if (view) replaceDocument(view, '');
      autosave?.resume('');
      restoredAt = null;
      confirmDiscard = false;
      return;
    }
    void takeRemote();
  }

  function formatTime(date: Date): string {
    return date.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  function formatDateTime(date: Date): string {
    return date.toLocaleString(dateLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  async function reauth() {
    await resolve(async () => {
      session = await signIn(open.userId);
      onsession(session);
      autosave?.resume();
    });
  }

  async function resolve(action: () => Promise<void>) {
    resolving = true;
    resolveError = '';
    try {
      await action();
    } catch (error) {
      resolveError = t('{0}。你的修改都還在，可以再試一次。', errorText(error));
    } finally {
      resolving = false;
    }
  }

  // 唯讀狀態改變時同步到編輯器；可以編輯時才回答其他分頁「我正在編輯」
  $effect(() => {
    const readOnly = locked;
    tabs.setEditing(!readOnly && !browsing);
    if (view) setEditorReadOnly(view, readOnly);
  });

  /** 改在這個分頁編輯：其他分頁改成唯讀並存好修改，稍後載入它存回 Drive 的最新內容 */
  function editHere() {
    tabs.takeOver();
    otherTab = null;
    setTimeout(() => void watch?.checkNow(), 2000);
  }

  /** 切換唯讀模式；還有修改沒存回 Drive 時先存好再切換 */
  function toggleReadOnlyMode() {
    if (!readOnlyMode && autosave?.isPaused) {
      // 衝突、等待確認等：存不了，要先處理提示列
      showNotice(t('這篇筆記有修改等你處理（見上方的提示列），處理完再切換成唯讀模式'));
      return;
    }
    if (!readOnlyMode && autosave && !autosave.isIdle) {
      autosave.saveNow();
      showNotice(t('還有修改沒存回 Drive，存好之後再切換成唯讀模式'));
      return;
    }
    readOnlyMode = !readOnlyMode;
    prefs.readOnly = readOnlyMode;
  }

  function cycleTheme() {
    setTheme(THEMES[theme].next);
  }

  function setTheme(next: ThemePref) {
    theme = next;
    prefs.theme = next;
    applyTheme(next);
  }

  /** 字體大小（F-THEME-5）：夾在範圍內、記住、馬上套用；筆記與介面各自獨立 */
  function setFontSizes(note: number, ui: number) {
    prefs.noteFontSize = note;
    prefs.uiFontSize = ui;
    noteFontSize = prefs.noteFontSize;
    uiFontSize = prefs.uiFontSize;
    applyFontSizes(noteFontSize, uiFontSize);
    // 字體大小改變後，編輯器要重新量一次行高（點擊位置才不會偏掉）
    requestAnimationFrame(() => view?.requestMeasure());
  }

  /** Ctrl+E：即時預覽 ⇄ 原始碼；在閱讀模式時回到即時預覽（F-ED-5） */
  function toggleMode() {
    setMode(mode === 'live' ? 'source' : 'live');
  }

  /** Ctrl+Shift+E：閱讀模式 ⇄ 即時預覽（F-ED-4） */
  function toggleReading() {
    setMode(mode === 'reading' ? 'live' : 'reading');
  }

  /** 模式按鈕：即時預覽 → 原始碼 → 閱讀 → 即時預覽 */
  function cycleMode() {
    setMode(mode === 'live' ? 'source' : mode === 'source' ? 'reading' : 'live');
  }

  /** 手機閱讀模式右下角的「編輯」：切回上次的編輯模式（即時預覽或原始碼），游標放進筆記 */
  function startEditing() {
    setMode(prefs.mode === 'reading' ? 'live' : prefs.mode);
    view?.focus();
  }

  function setReadableWidth(value: boolean) {
    readableWidth = value;
    prefs.readableWidth = value;
    // 寬度改變：編輯器重新量行高與換行，點擊位置才不會偏掉
    requestAnimationFrame(() => view?.requestMeasure());
  }

  function setToolbarVisible(value: boolean) {
    toolbarVisible = value;
    prefs.toolbarVisible = value;
    if (!value) showNotice(t('已隱藏格式工具列；要再顯示，到「主題」面板或命令面板（Ctrl+P）'));
  }

  function setToolbarLayout(device: ToolbarDevice, layout: ToolbarLayout) {
    toolbarLayouts = { ...toolbarLayouts, [device]: layout };
    prefs.setToolbarLayout(device, layout);
  }

  /** 專注模式（Ctrl+Alt+F，F-UI-15）：只留筆記，側欄、標題列、工具列、狀態列都收起來；切換筆記時維持 */
  function setFocusMode(value: boolean) {
    focusMode = value;
    prefs.focusMode = value;
    if (value) {
      themeMenuOpen = false;
      showNotice(t('專注模式：按 Ctrl+Alt+F 或右上角的按鈕回到一般畫面'));
    }
    requestAnimationFrame(() => view?.requestMeasure());
  }

  /** 有檔案拖進視窗（從檔案總管）：dragenter／dragleave 每經過一個元素都會觸發，用計數判斷是否還在視窗裡 */
  function hasFiles(event: DragEvent): boolean {
    return !!event.dataTransfer && [...event.dataTransfer.types].includes('Files');
  }

  function onWindowDragEnter(event: DragEvent) {
    if (!hasFiles(event)) return;
    dragDepth += 1;
    draggingFiles = true;
  }

  function onWindowDragLeave(event: DragEvent) {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) draggingFiles = false;
  }

  /** 檔案拖到筆記以外的地方：擋掉瀏覽器預設的「直接開啟那個檔案」（會離開編輯畫面） */
  function onWindowDragOver(event: DragEvent) {
    if (hasFiles(event)) event.preventDefault();
  }

  function onWindowDrop(event: DragEvent) {
    const files = hasFiles(event);
    dragDepth = 0;
    draggingFiles = false;
    // 編輯器已經處理（上傳附件）或拒絕（唯讀等，已顯示原因）時，事件已被擋下
    if (!files || event.defaultPrevented) return;
    event.preventDefault();
    if (!browsing) showNotice(t('要加入附件，請把檔案拖到筆記內容上'));
  }

  /** 分頁右鍵「關閉其他分頁」「關閉右側分頁」：目前的分頁被關掉時，先存好再換過去 */
  function closeTabsBy(tab: NoteTab, how: 'others' | 'right') {
    const info = vault;
    if (!info) return;
    if (tab.id === NEW_TAB) {
      // 還沒建立的新筆記（永遠在最右邊）：「關閉其他」就是關掉所有已開啟的筆記
      if (how === 'others') {
        noteTabs = [];
        prefs.setOpenTabs(info.id, noteTabs);
      }
      return;
    }
    const result = (how === 'others' ? closeOtherTabs : closeTabsToRight)(noteTabs, tab.id, fileId || null);
    if (!result.next) {
      noteTabs = result.tabs;
      prefs.setOpenTabs(info.id, noteTabs);
      return;
    }
    void goToNote(result.next, null, () => result.tabs);
  }

  /**
   * 分頁右鍵「複製筆記路徑」：和 Obsidian 一樣從 vault 資料夾開始、不含副檔名，例如「暫存資料夾/測試清單」
   * （2026-11-04 使用者要求；檔案可能在別處改名或移動過，先用檔案清單裡最新的路徑）
   */
  async function copyTabPath(tab: NoteTab) {
    const path = treeFiles.find((item) => item.id === tab.id)?.path ?? tab.path;
    const text = stripMd(path || tab.title);
    try {
      await navigator.clipboard.writeText(text);
      showNotice(t('已複製路徑：{0}', text));
    } catch {
      showNotice(t('瀏覽器不允許複製到剪貼簿'));
    }
  }

  /** 分頁右鍵「在檔案樹中顯示」：展開所在的資料夾、捲到那一列 */
  async function revealInTree(tab: NoteTab) {
    const path = treeFiles.find((item) => item.id === tab.id)?.path ?? tab.path;
    if (focusMode) setFocusMode(false);
    const next = new Set(expanded);
    for (const folder of ancestorsOf(path)) next.add(folder);
    expanded = next;
    if (vault) prefs.setExpandedFolders(vault.id, [...next]);
    if (!sidebarOpen) toggleSidebar();
    setLeftTab('files');
    await tick();
    const row = [...document.querySelectorAll<HTMLElement>('.sidebar.left .row.file')].find((item) => item.dataset.path === path);
    row?.scrollIntoView({ block: 'center' });
    row?.focus();
  }

  function setMobileReading(value: boolean) {
    mobileReading = value;
    prefs.mobileReading = value;
  }

  /** 螢幕鍵盤彈出或收起（看得到的畫面變了）：把游標捲回看得到的地方，打字的那一行不會被鍵盤擋住 */
  function keepCursorVisible() {
    const editor = view;
    if (!narrow || !editor?.hasFocus) return;
    editor.dispatch({ effects: EditorView.scrollIntoView(editor.state.selection.main.head, { y: 'nearest', yMargin: 32 }) });
  }

  /** 抽屜上的滑動（手機）：記下起點；放開時往外滑夠遠就收起抽屜 */
  function onDrawerTouchStart(event: TouchEvent) {
    const point = event.touches[0];
    swipeStart = narrow && event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null;
  }

  function onDrawerTouchEnd(event: TouchEvent, side: 'left' | 'right') {
    const start = swipeStart;
    swipeStart = null;
    const point = event.changedTouches[0];
    if (start && point && swipeCloses(point.clientX - start.x, point.clientY - start.y, side)) closeDrawers();
  }

  function setMode(next: EditorMode) {
    mode = next;
    prefs.mode = mode;
    if (view) setEditorMode(view, mode);
  }

  function errorText(error: unknown): string {
    if (error instanceof DriveError && error.status === 401) return t('登入已過期，請重新整理頁面');
    if (error instanceof DriveError && error.status === 404) return t('找不到檔案，或這個帳號沒有權限');
    return error instanceof Error ? error.message : String(error);
  }

  function onKeydown(event: KeyboardEvent) {
    // 窄螢幕的抽屜：Esc 收起（和點遮罩一樣，平板接鍵盤時用得到；2026-11-02 polish）。
    // 選字中的 Esc 給輸入法；彈出面板自己處理過的 Esc（defaultPrevented）不重複處理
    if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented && narrow && (sidebarOpen || rightOpen)) {
      closeDrawers();
      return;
    }
    const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
    // 焦點不在編輯器時也能用 Ctrl+S 存檔（F-SAVE-2）
    if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      autosave?.saveNow();
    }
    // Ctrl+O 快速切換（F-UI-5）；擋掉瀏覽器的「開啟檔案」
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      if (event.isComposing) return;
      openSwitcher();
    }
    // 專注模式（F-UI-15）
    if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f' && !event.isComposing) {
      event.preventDefault();
      setFocusMode(!focusMode);
    }
    // 分頁（F-UI-7）：瀏覽器保留了 Ctrl+W、Ctrl+Tab，改用 Ctrl+Alt+W 關閉、Ctrl+Alt+←／→ 切換
    if ((event.ctrlKey || event.metaKey) && event.altKey && vault && !event.isComposing) {
      const key = event.key.toLowerCase();
      if (key === 'w' && shownTabs.length > 1) {
        event.preventDefault();
        const current = shownTabs.find((tab) => tab.id === (fileId || NEW_TAB));
        if (current) closeTabItem(current);
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        stepTab(event.key === 'ArrowRight' ? 1 : -1);
      }
    }
    // Ctrl+P 命令面板（F-UI-8）；擋掉瀏覽器的列印
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      if (!event.isComposing) {
        switcherOpen = false;
        paletteOpen = true;
      }
    }
    // Ctrl+/ 快捷鍵一覽：先關掉命令面板、快速切換，避免兩個視窗疊在一起
    if (isShortcutsKey(event) && !event.isComposing) {
      event.preventDefault();
      switcherOpen = false;
      paletteOpen = false;
      shortcutsOpen = !shortcutsOpen;
    }
    // Ctrl+Shift+F 全文搜尋（F-UI-6）：打開左側欄的搜尋分頁
    if (mod && event.shiftKey && event.key.toLowerCase() === 'f' && vault) {
      event.preventDefault();
      openSearch();
    }
    // Ctrl+\ 收合／展開左側欄（F-UI-10，比照 Obsidian）
    if (mod && event.key === '\\' && vault) {
      event.preventDefault();
      toggleSidebar();
    }
  }

  /** 快速切換（Ctrl+O、手機標題列的按鈕）：vault 的檔案清單讀好才能用 */
  function openSwitcher() {
    if (vaultStatus === 'ready') {
      closeDrawers();
      switcherOpen = true;
    } else showNotice(vault ? t('正在讀取 vault 的檔案清單，請稍候再試') : t('單檔模式：這篇筆記不在 Obsidian vault 裡，沒有快速切換'));
  }

  function openSearch() {
    sidebarOpen = true;
    prefs.sidebarOpen = true;
    setLeftTab('search');
    searchFocus++;
  }

  function setLeftTab(tab: LeftTab) {
    leftTab = tab;
    prefs.leftTab = tab;
    if (tab === 'bookmarks') void refreshBookmarks();
  }

  /** 讀 Obsidian 的書籤（只讀 .obsidian/bookmarks.json）；同時只跑一次，檔案沒變就沿用上次的 */
  async function refreshBookmarks() {
    const info = vault;
    if (!info || bookmarkLoading) return;
    bookmarkLoading = true;
    // 換筆記時編輯器會重建：先顯示這個分頁上次讀到的書籤
    const known = lastBookmarks.get(info.id);
    if (known && bookmarks === EMPTY_BOOKMARKS) {
      bookmarks = known;
      bookmarkStatus = 'ready';
    }
    try {
      const loaded = await loadBookmarks(drive, info.id, bookmarks);
      if (vault?.id !== info.id) return;
      bookmarks = loaded;
      lastBookmarks.set(info.id, loaded);
      bookmarkStatus = 'ready';
    } catch {
      if (bookmarkStatus !== 'ready') bookmarkStatus = 'error';
    } finally {
      bookmarkLoading = false;
    }
  }

  /** 書籤的資料夾：在檔案樹展開到那裡，捲到那個資料夾 */
  async function revealFolder(path: string) {
    const next = new Set(expanded);
    for (const folder of [...ancestorsOf(`${path}/x`), path]) next.add(folder);
    expanded = next;
    if (vault) prefs.setExpandedFolders(vault.id, [...next]);
    setLeftTab('files');
    await tick();
    const row = [...document.querySelectorAll<HTMLElement>('.sidebar.left .row.folder')].find((item) => item.title === path);
    row?.scrollIntoView({ block: 'center' });
    row?.focus();
  }

  function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
    // 窄螢幕的抽屜一次只開一邊；開關不記住（避免電腦版的偏好被手機改掉）
    if (narrow) {
      if (sidebarOpen) rightOpen = false;
      return;
    }
    prefs.sidebarOpen = sidebarOpen;
  }

  /** 窄螢幕：收起抽屜（選了筆記、點遮罩時） */
  function closeDrawers() {
    if (!narrow) return;
    sidebarOpen = false;
    rightOpen = false;
  }

  /** 拖曳左側欄右邊的分隔線調整寬度，放開時記住（F-UI-10） */
  function startResize(event: PointerEvent, side: 'left' | 'right' = 'left') {
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = side === 'left' ? sidebarWidth : rightWidth;
    // 右側欄的分隔線在左邊：往左拖是變寬
    const sign = side === 'left' ? 1 : -1;
    const move = (e: PointerEvent) => {
      const width = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, startWidth + sign * (e.clientX - startX)));
      if (side === 'left') sidebarWidth = width;
      else rightWidth = width;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      if (side === 'left') prefs.sidebarWidth = sidebarWidth;
      else prefs.rightWidth = rightWidth;
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  /** 分隔線也能用鍵盤調整：左右方向鍵每次 16px */
  function resizeByKey(event: KeyboardEvent, side: 'left' | 'right' = 'left') {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    // 方向鍵往哪邊，分隔線就往哪邊移
    const delta = (event.key === 'ArrowLeft' ? -16 : 16) * (side === 'left' ? 1 : -1);
    if (side === 'left') {
      sidebarWidth = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, sidebarWidth + delta));
      prefs.sidebarWidth = sidebarWidth;
    } else {
      rightWidth = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, rightWidth + delta));
      prefs.rightWidth = rightWidth;
    }
  }

  function toggleFolder(path: string) {
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    expanded = next;
    if (vault) prefs.setExpandedFolders(vault.id, [...next]);
  }

  function collapseAll() {
    expanded = new Set();
    if (vault) prefs.setExpandedFolders(vault.id, []);
  }

  /**
   * 離開這篇之前先存回 Drive：有未存的修改就立刻存檔，最多等 5 秒。
   * 還是沒存好（離線、衝突、等待確認…）就不切換，修改留在畫面上，提示使用者（內容永遠不會遺失，PRODUCT.md 原則 4）。
   */
  async function leaveCurrent(): Promise<boolean> {
    const saver = autosave;
    if (!saver || (saver.isIdle && !saver.hasUnsavedChanges)) return true;
    if (saver.isPaused) {
      // 衝突、等待確認、登入過期等：存不了，不用等，直接請使用者先處理
      showNotice(t('這篇筆記有修改等你處理（見上方的提示列），處理完再切換；或按 Ctrl＋點擊在新分頁開啟。'));
      return false;
    }
    if (saver.hasUnsavedChanges) void saver.saveNow();
    const until = Date.now() + 5000;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (!saver.hasUnsavedChanges && !saver.isSaving) return true;
      // 存檔時才發現衝突、要確認等：不用等滿 5 秒
      if (saver.isPaused) break;
    }
    showNotice(t('這篇筆記還有修改沒存回 Drive，先不切換。等狀態列變成「已儲存」再試，或按 Ctrl＋點擊在新分頁開啟。'));
    return false;
  }

  /** 開啟 vault 裡的檔案（檔案樹、快速切換）：筆記在這個分頁開啟（newTab 時開新分頁），附件在新分頁用 Drive 檢視 */
  async function openFile(file: VaultFile, newTab: boolean, jumpTo: Jump | null = null) {
    const info = vault;
    if (!info) return;
    if (!isNote(file)) {
      window.open(`https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`, '_blank', 'noopener,noreferrer');
      return;
    }
    // 窄螢幕：選了筆記就收起抽屜，讓筆記佔滿畫面
    closeDrawers();
    if (file.id === fileId) {
      if (jumpTo && view) jumpToAnchor(view, jumpTo);
      return;
    }
    // newTab：插在目前分頁的右邊；否則取代目前的分頁（比照 Obsidian）
    await goToNote({ id: file.id, title: stripMd(file.name), path: file.path }, jumpTo, (list) =>
      openInTabs(list, fileId || null, { id: file.id, title: stripMd(file.name), path: file.path }, newTab),
    );
  }

  /** 記下這篇在分頁清單裡（已經有就更新名稱與路徑） */
  function rememberTab(vaultId: string, tab: NoteTab) {
    noteTabs = openInTabs(noteTabs, null, tab, true);
    prefs.setOpenTabs(vaultId, noteTabs);
  }

  /**
   * 換到另一篇筆記：先存回 Drive（存不好就不換），記下這篇的游標與捲動位置，更新分頁清單，再換過去。
   */
  async function goToNote(tab: NoteTab, jumpTo: Jump | null, nextTabs: (list: NoteTab[]) => NoteTab[]) {
    const info = vault;
    if (!info) return;
    await leaveThen(() => {
      noteTabs = nextTabs(noteTabs);
      prefs.setOpenTabs(info.id, noteTabs);
      navigate(noteUrl({ vaultId: info.id, fileId: tab.id, userId: open.userId, jump: jumpTo }), {
        vaultId: info.id,
        vaultName: info.name,
        filePath: tab.path,
      });
    });
  }

  function selectTab(tab: NoteTab) {
    if (tab.id === NEW_TAB || tab.id === fileId) return;
    // 檔案可能被改名或移動過：路徑以索引為準
    const path = treeFiles.find((item) => item.id === tab.id)?.path ?? tab.path;
    void goToNote({ ...tab, path }, null, (list) => list);
  }

  function closeTabItem(tab: NoteTab) {
    const info = vault;
    if (!info) return;
    if (tab.id === NEW_TAB) {
      // 還沒建立的新筆記：回到最後一個分頁
      const last = noteTabs.at(-1);
      if (last) selectTab(last);
      return;
    }
    const result = closeTab(noteTabs, tab.id, fileId || null);
    if (!result.next) {
      noteTabs = result.tabs;
      prefs.setOpenTabs(info.id, noteTabs);
      return;
    }
    const next = result.next;
    void goToNote(next, null, () => result.tabs);
  }

  function moveTabItem(from: number, to: number) {
    if (!vault || from >= noteTabs.length || to >= noteTabs.length) return;
    noteTabs = moveTab(noteTabs, from, to);
    prefs.setOpenTabs(vault.id, noteTabs);
  }

  function stepTab(step: 1 | -1) {
    const next = neighborTab(shownTabs, fileId || (create ? NEW_TAB : null), step);
    if (next) selectTab(next);
  }

  /** 開一篇新筆記（還沒建立；開始輸入才在 Drive 建立，F-LINK-3） */
  async function openNewNote(note: NewNote) {
    const info = vault;
    if (!info) return;
    const filePath = note.folderPath ? `${note.folderPath}/${note.name}` : note.name;
    await leaveThen(() => navigate(newNoteUrl(note, open.userId), { vaultId: info.id, vaultName: info.name, filePath }));
  }

  /**
   * 檔案樹的「新增筆記」「新增資料夾」（F-UI-2）。名稱檢查：S-17～S-20、同名、不在隱藏資料夾。
   * - 筆記：開一篇新筆記，開始輸入才建立（不打字就不會留下空白檔案）
   * - 資料夾：再向 Drive 確認一次同名（索引可能還沒更新）才建立，建立後立刻更新索引
   */
  async function createInTree(kind: 'note' | 'folder', folder: FolderNode, input: string): Promise<string | null> {
    const info = vault;
    const current = listing;
    if (!info || !current) return t('正在讀取 vault 的檔案清單，請稍候再試');
    if (readOnlyMode) return t('唯讀模式中不能建立新的筆記或資料夾');
    if (kind === 'note') {
      const plan = planNoteIn(folder.path, input, current);
      if (!plan.ok) return plan.message;
      void openNewNote({ vaultId: info.id, name: plan.name, folderId: plan.folderId, folderPath: plan.folderPath });
      return null;
    }
    const plan = planFolderIn(folder.path, input, current);
    if (!plan.ok) return plan.message;
    try {
      const siblings = await drive.listChildren(plan.folderId);
      const duplicate = findDuplicate(plan.name, siblings.map((file) => file.name));
      if (duplicate) return describeProblem({ kind: 'duplicate', existing: duplicate });
      const created = await drive.createFolder(plan.name, plan.folderId);
      logWrite('create-folder', created, plan.folderPath, null);
      // 立刻出現在檔案樹（不用等 Drive 的變更記錄）
      await vaultIndex?.addFolder(created.id, plan.folderPath);
    } catch (error) {
      return t('建立資料夾失敗：{0}', errorText(error));
    }
    return null;
  }

  /** 快速切換找不到時，用輸入的名稱開新筆記（位置依 Obsidian 的新筆記設定，同 [[連結]]） */
  function createFromSwitcher(name: string): string | null {
    const info = vault;
    const current = listing;
    if (!info || !current) return t('正在讀取 vault 的檔案清單，請稍候再試');
    if (readOnlyMode) return t('唯讀模式中不能建立新筆記');
    const plan = planNewNote(name, info.filePath, settings, current);
    if (!plan.ok) return plan.message;
    switcherOpen = false;
    void openNewNote({ vaultId: info.id, name: plan.name, folderId: plan.folderId, folderPath: plan.folderPath });
    return null;
  }

  function toggleRight() {
    rightOpen = !rightOpen;
    if (narrow) {
      if (rightOpen) sidebarOpen = false;
      return;
    }
    prefs.rightOpen = rightOpen;
  }

  function setRightTab(tab: RightTab) {
    rightTab = tab;
    prefs.rightTab = tab;
  }

  /** 視窗變窄到放不下右側欄時先收起來（不改記住的設定；再放寬時由使用者自己打開） */
  /**
   * 視窗寬度跨過窄螢幕的界線（轉向、拉窗）時切換版面：變窄時先收起抽屜，變寬時恢復電腦版記住的左側欄開關。
   * media query 的 change 事件和 resize 都會呼叫（有些環境不會發 change 事件）
   */
  function syncNarrow() {
    const now = window.matchMedia(NARROW_QUERY).matches;
    if (now === narrow) return;
    narrow = now;
    if (narrow) {
      sidebarOpen = false;
      rightOpen = false;
    } else {
      sidebarOpen = prefs.sidebarOpen;
    }
  }

  function onResizeWindow() {
    syncNarrow();
    // 窄螢幕的右側欄是抽屜，由使用者自己開關（手機鍵盤彈出也會觸發 resize，不能在這裡收起）
    if (narrow) return;
    if (rightOpen && window.innerWidth < RIGHT_SIDEBAR_MIN_WINDOW) rightOpen = false;
  }

  /** 打字時不要每個字都重算大綱：停 250ms 後才算 */
  function scheduleOutline(editor: EditorView) {
    if (outlineTimer) clearTimeout(outlineTimer);
    outlineTimer = setTimeout(() => {
      outlineTimer = null;
      if (view !== editor) return;
      outline = outlineOf(editor.state);
      properties = frontmatterOf(editor.state.doc.toString())?.properties ?? null;
    }, 250);
  }

  /** 點大綱的標題：捲到那個標題，游標放在標題開頭 */
  function jumpToHeading(item: OutlineItem) {
    const editor = view;
    if (!editor) return;
    closeDrawers();
    const pos = Math.min(item.from, editor.state.doc.length);
    editor.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 48 }) });
    editor.focus();
  }

  /** 點反向連結的提及：開啟那篇並跳到那一行 */
  function openMention(file: VaultFile, mention: Mention, newTab: boolean) {
    void openFile(file, newTab, { heading: null, block: null, line: mention.line });
  }

  /**
   * 命令面板的命令：依目前的狀態列出能用的（單檔模式沒有 vault 的命令；唯讀時沒有格式命令）。
   * 名稱和按鈕上的說明一致，快捷鍵比照 Obsidian（規格書附錄 C）。
   */
  function paletteCommands(): PaletteCommand[] {
    const list: PaletteCommand[] = [];
    if (vault) {
      list.push(
        { id: 'quick-switcher', name: t('快速切換：開啟筆記'), shortcut: 'Ctrl+O', run: () => (switcherOpen = true) },
        { id: 'search', name: t('全文搜尋'), shortcut: 'Ctrl+Shift+F', run: openSearch },
        { id: 'toggle-left', name: sidebarOpen ? t('收合左側欄') : t('展開左側欄'), shortcut: 'Ctrl+\\', run: toggleSidebar },
        { id: 'file-tree', name: t('顯示檔案樹'), run: () => ((sidebarOpen = true), (prefs.sidebarOpen = true), setLeftTab('files')) },
      );
      list.push(
        { id: 'daily-today', name: t('日記：開啟今天的日記'), run: openTodayNote },
        { id: 'daily-prev', name: t('日記：前一篇日記'), run: () => openAdjacentDaily(-1) },
        { id: 'daily-next', name: t('日記：後一篇日記'), run: () => openAdjacentDaily(1) },
      );
      if (templateSettings.folder && !locked) {
        list.push({ id: 'template', name: t('範本：插入範本'), run: () => (templatePickerOpen = true) });
      }
      if (shownTabs.length > 1) {
        list.push(
          { id: 'tab-next', name: t('下一個分頁'), shortcut: 'Ctrl+Alt+→', run: () => stepTab(1) },
          { id: 'tab-prev', name: t('上一個分頁'), shortcut: 'Ctrl+Alt+←', run: () => stepTab(-1) },
          {
            id: 'tab-close',
            name: t('關閉目前的分頁'),
            shortcut: 'Ctrl+Alt+W',
            run: () => {
              const current = shownTabs.find((tab) => tab.id === (fileId || NEW_TAB));
              if (current) closeTabItem(current);
            },
          },
        );
      }
    }
    list.push(
      { id: 'toggle-right', name: rightOpen ? t('收合右側欄') : t('展開右側欄'), run: toggleRight },
      { id: 'backlinks', name: t('顯示反向連結'), run: () => ((rightOpen = true), (prefs.rightOpen = true), setRightTab('backlinks')) },
      { id: 'outline', name: t('顯示大綱'), run: () => ((rightOpen = true), (prefs.rightOpen = true), setRightTab('outline')) },
      { id: 'properties', name: t('顯示屬性'), run: () => ((rightOpen = true), (prefs.rightOpen = true), setRightTab('properties')) },
      { id: 'toggle-mode', name: mode === 'live' ? t('切換到原始碼模式') : t('切換到即時預覽'), shortcut: 'Ctrl+E', run: toggleMode },
      { id: 'toggle-reading', name: mode === 'reading' ? t('離開閱讀模式') : t('切換到閱讀模式'), shortcut: 'Ctrl+Shift+E', run: toggleReading },
      { id: 'theme', name: t('切換主題（目前：{0}）', THEMES[theme].name), run: cycleTheme },
      { id: 'theme-panel', name: t('主題與字體大小…'), run: () => (themeMenuOpen = true) },
      { id: 'focus-mode', name: focusMode ? t('離開專注模式') : t('專注模式：只顯示筆記'), shortcut: 'Ctrl+Alt+F', run: () => setFocusMode(!focusMode) },
      { id: 'readable-width', name: readableWidth ? t('筆記佔滿整個寬度（取消限制行寬）') : t('限制行寬'), run: () => setReadableWidth(!readableWidth) },
      ...(narrow ? [] : [{ id: 'toolbar', name: toolbarVisible ? t('隱藏格式工具列') : t('顯示格式工具列'), run: () => setToolbarVisible(!toolbarVisible) }]),
      { id: 'toolbar-customize', name: t('自訂格式工具列'), run: () => (toolbarCustomizerOpen = true) },
      { id: 'note-font-bigger', name: t('放大筆記字體'), run: () => setFontSizes(noteFontSize + 1, uiFontSize) },
      { id: 'note-font-smaller', name: t('縮小筆記字體'), run: () => setFontSizes(noteFontSize - 1, uiFontSize) },
      { id: 'ui-font-bigger', name: t('放大介面字體'), run: () => setFontSizes(noteFontSize, uiFontSize + 1) },
      { id: 'ui-font-smaller', name: t('縮小介面字體'), run: () => setFontSizes(noteFontSize, uiFontSize - 1) },
      { id: 'font-reset', name: t('重設字體大小（筆記與介面）'), run: () => setFontSizes(NOTE_FONT_RANGE.default, UI_FONT_RANGE.default) },
      { id: 'find', name: t('在這篇筆記中搜尋與取代'), shortcut: 'Ctrl+F', run: () => view && (openSearchPanel(view), true) },
    );
    if (readOnlyReason === null) {
      list.push({ id: 'read-only', name: readOnlyMode ? t('關閉唯讀模式') : t('開啟唯讀模式'), run: toggleReadOnlyMode });
    }
    // 只開 vault、還沒有筆記時，沒有存檔與格式命令
    if (!locked && !browsing) {
      list.push({ id: 'save', name: t('立即存回 Drive'), shortcut: 'Ctrl+S', run: () => autosave?.saveNow() });
      list.push(...formatCommands(() => view));
    }
    list.push({ id: 'oplog', name: t('開啟操作記錄（MD-Editor 對 Drive 的寫入）'), run: () => (opLogOpen = true) });
    list.push({ id: 'shortcuts', name: t('顯示快捷鍵一覽'), shortcut: SHORTCUTS_KEY, run: () => (shortcutsOpen = true) });
    // 使用說明另開瀏覽器分頁：不離開正在編輯的筆記
    list.push({ id: 'language', name: t('介面語言…'), run: () => (themeMenuOpen = true) });
    list.push({ id: 'sponsor', name: t('請我喝杯咖啡（贊助，在新分頁開啟）'), run: () => window.open(sponsorUrl(), '_blank', 'noopener,noreferrer') });
    list.push({ id: 'help', name: t('開啟使用說明（新分頁）'), run: () => window.open('/help', '_blank', 'noopener') });
    // 回首頁：選別的 vault 或筆記（先存回 Drive，存不好就不離開）
    list.push({
      id: 'home',
      name: t('回首頁（開啟其他 vault 或筆記）'),
      run: () => void goHome(),
    });
    if (vault) list.push({ id: 'vaults', name: t('切換 vault'), run: () => (vaultMenuOpen = true) });
    list.push({
      id: 'public-computer',
      name: publicComputer ? t('關閉公用電腦模式（重新整理後生效）') : t('開啟公用電腦模式：不在這台電腦保留筆記內容、索引、操作記錄（重新整理後生效）'),
      run: () => {
        setPublicComputer(!publicComputer);
        showNotice(publicComputer ? t('已關閉公用電腦模式，重新整理頁面後生效') : t('已開啟公用電腦模式，重新整理頁面後生效'));
      },
    });
    if (fileId) {
      list.push({
        id: 'open-in-drive',
        name: t('在 Google Drive 中開啟這篇（含版本記錄）'),
        run: () => window.open(`https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`, '_blank', 'noopener,noreferrer'),
      });
    }
    return list;
  }

  function runCommand(command: PaletteCommand) {
    paletteOpen = false;
    recentCommands = [command.id, ...recentCommands.filter((id) => id !== command.id)].slice(0, 10);
    prefs.recentCommands = recentCommands;
    // 先讓命令面板關掉、焦點回到編輯區，再執行（有些命令會再打開別的浮層或移動焦點）
    view?.focus();
    queueMicrotask(command.run);
  }

  /**
   * 嵌入的筆記（![[筆記]]、連結預覽）：同一個版本（內容雜湊）只下載一次。嵌入只畫看得到的部分，
   * 捲出畫面再捲回來會重新畫，沒有這份快取的話每次都要重新從 Drive 下載。
   */
  function loadEmbeddedNote(file: EmbedFile): Promise<string> {
    const md5 = treeFiles.find((item) => item.id === file.id)?.md5Checksum ?? '';
    const key = `${file.id}:${md5}`;
    let text = noteTexts.get(key);
    if (!text) {
      text = drive.download(file.id).then((bytes) => {
        const decoded = decodeNote(bytes);
        return decoded.editable ? decoded.text : '';
      });
      // 失敗時不要記住，下次重新嘗試
      text.catch(() => noteTexts.delete(key));
      noteTexts.set(key, text);
    }
    return text;
  }

  /**
   * 嵌入的圖片：先找這台電腦的快取（內容雜湊相同才用），沒有再從 Drive 下載（唯讀），下載後存進快取（F-ATT-3）。
   */
  function loadImage(file: EmbedFile): Promise<string> {
    const md5 = treeFiles.find((item) => item.id === file.id)?.md5Checksum ?? '';
    const key = `${file.id}:${md5}`;
    let url = imageUrls.get(key);
    if (!url) {
      url = (async () => {
        // 類型一律依副檔名（不用 Drive 上記錄的類型，也不沿用快取裡的類型）：見 imageMimeType 的說明
        const type = imageMimeType(file.name);
        const cached = md5 ? await indexStore.getBlob(file.id, md5).catch(() => null) : null;
        if (cached) return URL.createObjectURL(cached.type === type ? cached : new Blob([cached], { type }));
        const bytes = await drive.download(file.id);
        const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
        if (md5) void indexStore.putBlob(file.id, md5, blob).catch(() => undefined);
        return URL.createObjectURL(blob);
      })();
      // 失敗時不要記住，下次重新嘗試
      url.catch(() => imageUrls.delete(key));
      imageUrls.set(key, url);
    }
    return url;
  }

  /**
   * 貼上或拖曳檔案（F-ATT-6）：上傳到 Obsidian 設定的附件資料夾，完成後在原本的位置插入嵌入語法。
   * 唯讀、單檔模式、vault 還沒讀完時不處理，提示原因。回傳 true 表示已經處理（不讓瀏覽器做預設的貼上）。
   */
  function pasteFiles(files: File[], pos: number): boolean {
    if (locked) {
      showNotice(t('這篇筆記目前是唯讀，不能貼上附件'));
      return true;
    }
    if (!vault || vaultStatus !== 'ready' || !listing) {
      showNotice(vault ? t('正在讀取 vault 的檔案清單，請稍候再貼上') : t('單檔模式：這篇筆記不在 Obsidian vault 裡，不能上傳附件'));
      return true;
    }
    if (!fileId) {
      showNotice(t('新筆記還沒建立：先打幾個字讓筆記建立好，再貼上附件'));
      return true;
    }
    const at = { pos };
    insertPoints.add(at);
    void uploadFiles(files, at, false);
    return true;
  }

  async function uploadFiles(files: File[], at: { pos: number }, createFolder: boolean) {
    const info = vault;
    const current = listing;
    if (!info || !current) return;
    // 確認建立資料夾、按「重試」時再檢查一次：等待期間可能開了唯讀模式，或別的分頁接手編輯（F-SAVE-10）
    if (locked) {
      insertPoints.delete(at);
      pendingUpload = null;
      showNotice(t('這篇筆記目前是唯讀，附件沒有上傳'));
      return;
    }
    const folderPath = attachmentFolder(settings.attachmentFolderPath, info.filePath);
    if (folderPath === null) {
      insertPoints.delete(at);
      showNotice(t('Obsidian 的附件資料夾設定「{0}」無法使用（不能是隱藏資料夾或 vault 外面）', settings.attachmentFolderPath));
      return;
    }
    let folderId = current.folders.get(folderPath);
    let actualFolder = folderPath;
    if (!folderId && !createFolder) {
      // 附件資料夾不存在：經使用者確認才建立（F-ATT-6）
      pendingUpload = { files, at, reason: 'folder', folder: folderPath };
      return;
    }
    pendingUpload = null;
    uploading += files.length;
    const inserted: string[] = [];
    try {
      if (!folderId) ({ id: folderId, path: actualFolder } = await createFolders(folderPath));
      // 再向 Drive 確認一次同名（索引可能還沒更新），重名時加「 1」「 2」（鐵則 S-21）
      const existing = (await drive.listChildren(folderId)).map((item) => item.name);
      for (const file of files) {
        // 上傳途中改成唯讀：剩下的不再寫入（留在「重試」裡）
        if (locked) throw new Error(t('這篇筆記已改成唯讀'));
        const extension = (file.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
        // 剪貼簿裡的截圖沒有檔名（或是瀏覽器給的 image.png）：用 Obsidian 的命名
        const pasted = !file.name || /^image\.(png|jpe?g|gif|webp)$/i.test(file.name);
        const name = uniqueAttachmentName(pasted ? pastedImageName(new Date(), extension) : safeAttachmentName(file.name), existing);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const meta = await drive.createFile(name, folderId, bytes, file.type || 'application/octet-stream');
        logWrite('upload', meta, actualFolder ? `${actualFolder}/${name}` : name, null);
        existing.push(name);
        uploading--;
        const entry = toVaultFile(meta, actualFolder ? `${actualFolder}/${name}` : name, folderId);
        await vaultIndex?.addFile(entry);
        inserted.push(embedText(entry));
      }
    } catch (error) {
      uploading = Math.max(0, uploading - (files.length - inserted.length));
      const rest = files.slice(inserted.length);
      pendingUpload = { files: rest, at, reason: 'failed', folder: folderPath, message: errorText(error) };
    } finally {
      if (inserted.length > 0 && view) {
        const text = inserted.join('\n');
        const pos = Math.min(at.pos, view.state.doc.length);
        view.dispatch({ changes: { from: pos, insert: text }, userEvent: 'input.paste' });
        at.pos = pos + text.length;
      }
      if (pendingUpload?.at !== at) insertPoints.delete(at);
    }
  }

  /** 一層一層建立附件資料夾（使用者確認過）；每一層都檢查名稱與同名（S-17～S-20） */
  /** 回傳最後一層的資料夾 ID 與實際路徑（沿用了只差大小寫的既有資料夾時，路徑用它的實際名稱） */
  async function createFolders(folderPath: string): Promise<{ id: string; path: string }> {
    const current = listing;
    if (!current) throw new Error(t('vault 的檔案清單還沒讀完'));
    let parentPath = '';
    let parentId = current.folders.get('') ?? '';
    for (const part of folderPath.split('/')) {
      const path = parentPath ? `${parentPath}/${part}` : part;
      const known = current.folders.get(path);
      if (known) {
        parentPath = path;
        parentId = known;
        continue;
      }
      const plan = planFolderIn(parentPath, part, current);
      if (!plan.ok) throw new Error(plan.message);
      // 再向 Drive 確認一次（索引可能還沒更新）：已經有同名的資料夾（含只差大小寫、NFC／NFD）就沿用，
      // 不再建一個只差大小寫的（S-19）；同名的是檔案就不能建
      const siblings = await drive.listChildren(parentId);
      const duplicate = findDuplicate(plan.name, siblings.map((item) => item.name));
      const same = duplicate === null ? undefined : siblings.find((item) => item.name === duplicate);
      if (same && same.mimeType !== FOLDER_MIME) throw new Error(describeProblem({ kind: 'duplicate', existing: same.name }));
      let id = same?.id;
      // 沿用的資料夾用它在 Drive 上的實際名稱記路徑
      let actualPath = parentPath ? `${parentPath}/${same?.name ?? plan.name}` : (same?.name ?? plan.name);
      if (!id) {
        const created = await drive.createFolder(plan.name, parentId);
        logWrite('create-folder', created, path, null);
        id = created.id;
        actualPath = path;
      }
      await vaultIndex?.addFolder(id, actualPath);
      parentPath = actualPath;
      parentId = id;
    }
    return { id: parentId, path: parentPath };
  }

  /** 插入的嵌入語法：依 Obsidian 的連結格式設定（`![[檔名]]` 或 `![](路徑)`） */
  function embedText(file: VaultFile): string {
    const info = vault;
    const files = [...treeFiles.filter((item) => item.id !== file.id), file];
    const path = linkPath(files, file, info?.filePath ?? '', settings);
    return settings.useMarkdownLinks ? `![](${path})` : `![[${path}]]`;
  }

  function cancelUpload() {
    if (pendingUpload) insertPoints.delete(pendingUpload.at);
    pendingUpload = null;
  }

  /**
   * 記下一次寫入（鐵則 S-22）：每個呼叫 Drive 寫入的地方都要呼叫（tests/safety 會檢查）。
   * 記錄失敗不影響存檔。
   */
  function logWrite(action: OpAction, written: FileMeta, path: string, sizeBefore: string | null | undefined) {
    const size = (value: string | null | undefined) => (value === null || value === undefined || value === '' ? null : Number(value));
    void opLog.record({
      at: Date.now(),
      vaultId: vault?.id ?? null,
      fileId: written.id,
      path,
      action,
      before: action === 'update' ? size(sizeBefore) : null,
      after: size(written.size),
      version: written.version ?? null,
    });
  }

  /**
   * 開啟今天的日記（F-PLUG-1）：依 Obsidian 日記外掛的資料夾與日期格式找檔案；
   * 不存在時只提示，不自動建立（避免和手機 Obsidian 同時建立同名檔案，規格書第 10 章、R12）。
   */
  function openTodayNote() {
    const found = findDailyNote(treeFiles, dailySettings, new Date());
    if (found) void openFile(found, false);
    else showNotice(t('今天的日記「{0}」還沒建立，請在 Obsidian 建立', dailyNotePath(dailySettings, new Date())));
  }

  /** 前一篇／後一篇已經存在的日記（F-PLUG-2）：目前這篇是日記時以它為準，否則以今天為準 */
  function openAdjacentDaily(step: 1 | -1) {
    const current = treeFiles.find((file) => file.id === fileId);
    const from = (current && dateOfDailyNote(current, dailySettings)) || new Date();
    const found = adjacentDailyNote(treeFiles, dailySettings, from, step);
    if (found) void openFile(found, false);
    else showNotice(step < 0 ? t('一年內沒有更早的日記') : t('一年內沒有更晚的日記'));
  }

  /**
   * 插入範本（F-PLUG-3）：讀取範本內容（唯讀），替換 {{title}}、{{date}}、{{time}} 等變數後插入游標處。
   * 只改目前這篇（使用者自己選的動作），之後照常自動儲存。
   */
  async function insertTemplate(file: VaultFile) {
    templatePickerOpen = false;
    const editor = view;
    if (!editor || locked) return;
    try {
      const decoded = decodeNote(await drive.download(file.id));
      if (!decoded.editable) {
        showNotice(t('範本「{0}」不是 UTF-8 文字，無法插入', titleOf(file.path)));
        return;
      }
      // decodeNote 已經把換行統一成 LF
      const text = fillTemplate(decoded.text, { title: titleOf(fileName), now: new Date(), settings: templateSettings });
      const range = editor.state.selection.main;
      editor.dispatch({ changes: { from: range.from, to: range.to, insert: text }, selection: { anchor: range.from + text.length }, userEvent: 'input.paste' });
      editor.focus();
    } catch (error) {
      showNotice(t('無法讀取範本：{0}', errorText(error)));
    }
  }

  /**
   * 切換到另一個 vault（F-VAULT-3）：打開那個 vault 上次的分頁；沒有分頁時只開 vault（檔案樹＋歡迎畫面，F-OPEN-10）。
   */
  async function switchVault(target: { id: string; name: string }) {
    vaultMenuOpen = false;
    const tab = prefs.openTabs(target.id)[0];
    await leaveThen(() =>
      tab
        ? navigate(noteUrl({ vaultId: target.id, fileId: tab.id, userId: open.userId }), { vaultId: target.id, vaultName: target.name, filePath: tab.path })
        : navigate(vaultUrl(target.id, open.userId), { vaultId: target.id, vaultName: target.name, filePath: '' }),
    );
  }

  /**
   * 單檔模式的「指定 vault…」（F-OPEN-6）：選擇視窗從這篇筆記所在的資料夾開始，往上可以選到任何一層。
   */
  async function openVaultPicker() {
    const parentId = meta?.parents?.[0];
    if (!parentId) {
      showNotice(t('讀不到這篇筆記所在的資料夾，無法指定 vault'));
      return;
    }
    try {
      pickVault = await createDriveBrowser(drive).ancestors(parentId);
    } catch (error) {
      showNotice(t('讀不到這篇筆記所在的資料夾：{0}', errorText(error)));
    }
  }

  /**
   * 選好了 vault：必須是這篇筆記的上層資料夾。沒有 .obsidian 的資料夾記成手動指定的 vault（只記在這台電腦，
   * 不在 Drive 建立任何檔案，F-VAULT-4），然後重新開啟這篇，就會判定為這個 vault。
   */
  async function chooseVaultForNote(folder: FolderCrumb, hasObsidian: boolean): Promise<string | null> {
    if (!meta) return t('這篇筆記還沒讀完');
    if (!(await createDriveBrowser(drive).contains(folder.id, meta))) return t('這篇筆記不在「{0}」裡面，請選它的上層資料夾', folder.name);
    if (!(await leaveCurrent())) return t('這篇筆記還有修改沒存回 Drive，先等狀態列變成「已儲存」再試');
    if (!hasObsidian) prefs.addManualVault(folder.id);
    pickVault = null;
    navigate(noteUrl({ vaultId: null, fileId, userId: open.userId, resourceKey: open.resourceKey }));
    return null;
  }

  /** 從清單移除 vault（F-VAULT-4）：清除那個 vault 在這台電腦的索引與設定，不會動到 Drive 上的任何檔案 */
  function removeVault(target: { id: string; name: string }) {
    // 目前開著的 vault：索引還在背景更新，刪掉也會被寫回來，先切換到別的 vault 再移除
    if (target.id === vault?.id) {
      showNotice(t('「{0}」正開著，請先切換到別的 vault 或回首頁，再從清單移除', target.name));
      return;
    }
    prefs.forgetVault(target.id);
    recentVaults = prefs.recentVaults();
    void indexStore.deleteVault(target.id).catch(() => undefined);
    showNotice(t('已從清單移除「{0}」，並清除這台電腦上的索引', target.name));
  }

  function closeSwitcher() {
    switcherOpen = false;
    view?.focus();
  }

  /** 切到別的分頁或關閉前，立刻寫入還在等待的草稿；切回來時立即檢查 Drive 上的版本（F-CONF-3） */
  function onVisibility() {
    if (document.visibilityState === 'hidden') void drafts?.flush();
    else {
      void watch?.checkNow();
      // 切回來時看看 Obsidian 有沒有改書籤（檔案沒變就不重新下載）
      void refreshBookmarks();
    }
  }

  function onOnline() {
    autosave?.online();
    void watch?.checkNow();
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    // 還有未存回 Drive 的修改時，關閉分頁前先警告（F-SAVE-6）
    if (autosave?.hasUnsavedChanges && !leaving) event.preventDefault();
  }
</script>

<svelte:window
  onkeydown={onKeydown}
  onresize={onResizeWindow}
  ondragenter={onWindowDragEnter}
  ondragleave={onWindowDragLeave}
  ondragover={onWindowDragOver}
  ondrop={onWindowDrop}
  onbeforeunload={onBeforeUnload}
  onpagehide={() => void drafts?.flush()}
  ononline={onOnline}
/>
<svelte:document onvisibilitychange={onVisibility} />

<!-- 狀態列的 vault、公用電腦模式、上傳與索引進度、字數：電腦版放在狀態列，手機版收在「詳細資訊」面板 -->
{#snippet statusExtras()}
      <span class="muted vault" title={VAULT_HINT[vaultStatus]}>
        {#if vault}
          <button
            type="button"
            class="vault-button"
            aria-haspopup="dialog"
            aria-expanded={vaultMenuOpen}
            title={t('切換到其他 vault')}
            onclick={() => ((vaultMenuOpen = !vaultMenuOpen), (statusDetailsOpen = false))}
            onmousedown={(event) => vaultMenuOpen && event.stopPropagation()}
          >
            {t('vault：{0}', vault.name)}
          </button>
        {:else if vaultStatus === 'single'}{t('單檔模式')}<button
            type="button"
            class="vault-button pick"
            title={t('手動選擇這篇筆記所屬的 vault')}
            onclick={() => void openVaultPicker()}
          ><FolderSearch size={14} strokeWidth={1.75} aria-hidden="true" />{t('指定 vault…')}</button
          >{:else}{t('正在判定 vault…')}{/if}
        {#if vaultStatus === 'files'}{t('（讀取檔案清單中）')}{:else if vaultStatus === 'error'}{t('（檔案清單讀取失敗）')}{/if}
      </span>
      {#if publicComputer}
        <span class="muted" title={t('公用電腦模式：筆記內容、索引、操作記錄和最近用過的 vault 都不留在這台電腦，關掉分頁就清除；用完仍請「登出並清除本機資料」')}>{t('公用電腦模式')}</span>
      {/if}
      {#if uploading > 0}
        <span class="muted indexing" title={t('正在上傳貼上的附件')}>
          <LoaderCircle size={14} aria-hidden="true" />{t('上傳附件中（{0}）', uploading)}
        </span>
      {/if}
      {#if indexProgress}
        <span class="muted indexing" title={t('在背景建立 vault 索引，不影響編輯')}>
          <LoaderCircle size={14} aria-hidden="true" />{t('索引中 {0}/{1}', indexProgress.done.toLocaleString(dateLocale()), indexProgress.total.toLocaleString(dateLocale()))}
        </span>
      {/if}
      {#if !browsing}
        <span class="muted count" title={t('不含空白與換行；閱讀時間以每分鐘約 400 字估算')}>
          {t('{0}{1} 字{2}', selectionCount > 0 ? t('已選取 {0} 字 / ', selectionCount.toLocaleString(dateLocale())) : '', charCount.toLocaleString(dateLocale()), charCount > 0 ? t(' · 約 {0} 分鐘讀完', readingMinutes(charCount)) : '')}
        </span>
      {/if}
{/snippet}

{#if phase === 'loading'}
  <main class="center"><p class="muted">{t('正在從 Google Drive 讀取筆記…')}</p></main>
{:else if phase === 'error'}
  <main class="center">
    <p role="alert">{message}</p>
    <div class="error-actions">
      <button type="button" class="text-button" onclick={() => location.reload()}>{t('重新載入')}</button>
      <!-- 打不開這篇時的出路：回首頁選別的 vault 或筆記 -->
      <a class="text-button" href="/">{t('回首頁')}</a>
    </div>
  </main>
{:else}
  <div class="shell" class:editing={narrow && editing} class:focus={focusMode}>
    <!-- 跳到編輯區：鍵盤使用者不用先經過標題列、工具列、整棵檔案樹（平常看不到，按 Tab 才出現） -->
    <button type="button" class="skip-link" onclick={focusMain}>{t('跳到編輯區')}</button>
    <header class="titlebar">
      <!-- 回首頁：先把這篇存回 Drive 再離開；Ctrl＋點擊或中鍵照瀏覽器的方式在新分頁開首頁（手機版收進「更多」選單） -->
      {#if !narrow}
      <a
        class="mode icon-only home-link"
        href="/"
        title={t('回首頁（開啟其他 vault 或筆記）')}
        aria-label={t('回首頁')}
        onclick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          void goHome();
        }}
      >
        <House size={16} strokeWidth={1.75} aria-hidden="true" />
      </a>
      {/if}
      {#if vault}
        <button
          type="button"
          class="mode icon-only"
          aria-pressed={sidebarOpen}
          title={sidebarOpen ? t('收合左側欄（Ctrl+\\）') : t('展開左側欄（Ctrl+\\）')}
          aria-label={sidebarOpen ? t('收合左側欄') : t('展開左側欄')}
          onmousedown={(event) => event.preventDefault()}
          onclick={toggleSidebar}
        >
          <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {/if}
      {#if vault && narrow}
        <!-- 手機（窄螢幕）沒有 Ctrl+O：標題列放一個快速開啟按鈕（2026-11-01 使用者要求） -->
        <button
          type="button"
          class="mode icon-only"
          title={t('快速開啟筆記（Ctrl+O）')}
          aria-label={t('快速開啟筆記')}
          onmousedown={(event) => event.preventDefault()}
          onclick={openSwitcher}
        >
          <FileSearch size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {/if}
      {#if vault && narrow && shownTabs.length > 0}
        <!-- 手機放不下分頁列：只顯示目前筆記的名稱，點一下列出開啟的筆記（F-UI-5） -->
        <button
          type="button"
          class="note-title"
          aria-haspopup="dialog"
          aria-expanded={tabListOpen}
          title={t('已開啟的筆記')}
          onmousedown={(event) => {
            event.preventDefault();
            if (tabListOpen) event.stopPropagation();
          }}
          onclick={() => (tabListOpen = !tabListOpen)}
        >
          <span class="name">{activeTitle}</span>
          {#if shownTabs.length > 1}<span class="tab-count" aria-label={t('，共 {0} 篇', shownTabs.length)}>{shownTabs.length}</span>{/if}
          <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {:else if vault && shownTabs.length > 0}
        <TabBar
          tabs={shownTabs}
          activeId={fileId || NEW_TAB}
          pendingId={NEW_TAB}
          onselect={selectTab}
          onclose={closeTabItem}
          onmove={moveTabItem}
          oncloseothers={(tab) => closeTabsBy(tab, 'others')}
          oncloseright={(tab) => closeTabsBy(tab, 'right')}
          oncopypath={(tab) => void copyTabPath(tab)}
          onreveal={(tab) => void revealInTree(tab)}
        />
      {:else}
        <h1 title={fileName || vault?.name}>{fileName || vault?.name || ''}</h1>
      {/if}
      <!-- 贊助（F-UI-17）：電腦版在標題列右側按鈕群的最左邊（2026-12-21 使用者要求從狀態列移上來）；手機版在「更多」選單 -->
      {#if !narrow}<SponsorLink size="small" />{/if}
      {#if readOnlyReason === null && !browsing && (otherTab || protectedFile)}
        <!-- 筆記被鎖成唯讀（不是使用者開的唯讀模式）：顯示鎖頭與原因，不顯示「可編輯」，免得和狀態列的「唯讀」互相矛盾 -->
        <span class="mode locked" title={protectedFile ? t('Obsidian 設定資料夾（.obsidian）裡的檔案只能唯讀') : t('這篇筆記正在另一個分頁編輯，這裡先唯讀')}>
          <Lock size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('唯讀：{0}', protectedFile ? t('設定檔') : t('另一個分頁編輯中'))}</span>
        </span>
      {:else if readOnlyReason === null && !browsing}
        <button
          type="button"
          class="mode"
          class:on={readOnlyMode}
          aria-pressed={readOnlyMode}
          title={t('唯讀模式：開啟後只能瀏覽，不會寫入 Drive')}
          onmousedown={(event) => event.preventDefault()}
          onclick={toggleReadOnlyMode}
        >
          {#if readOnlyMode}
            <Lock size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('唯讀模式')}</span>
          {:else}
            <PencilLine size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('可編輯')}</span>
          {/if}
        </button>
      {/if}
      {#if !narrow}
      <button
        type="button"
        class="mode icon-only"
        title={t('{0}（點一下調整深淺色、語言與字體大小）', THEMES[theme].label)}
        aria-label={THEMES[theme].label}
        aria-haspopup="dialog"
        aria-expanded={themeMenuOpen}
        onmousedown={(event) => {
          event.preventDefault();
          // 面板開著時按按鈕是關閉：擋掉面板的「點外面關閉」，避免關了又馬上打開
          if (themeMenuOpen) event.stopPropagation();
        }}
        onclick={() => (themeMenuOpen = !themeMenuOpen)}
      >
        {#if theme === 'light'}
          <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
        {:else if theme === 'dark'}
          <Moon size={16} strokeWidth={1.75} aria-hidden="true" />
        {:else}
          <SunMoon size={16} strokeWidth={1.75} aria-hidden="true" />
        {/if}
      </button>
      {/if}
      {#if !browsing}
      <button
        type="button"
        class="mode"
        title={t('切換模式：即時預覽 → 原始碼 → 閱讀（Ctrl+E 切換即時預覽／原始碼，Ctrl+Shift+E 切換閱讀模式）')}
        onmousedown={(event) => event.preventDefault()}
        onclick={cycleMode}
      >
        {#if mode === 'live'}
          <Eye size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('即時預覽')}</span>
        {:else if mode === 'source'}
          <FileCode size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('原始碼')}</span>
        {:else}
          <BookOpen size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t('閱讀')}</span>
        {/if}
      </button>
      {/if}
      <SignOut
        bind:this={signOut}
        iconOnly
        hideTrigger={narrow}
        token={() => session?.token ?? null}
        unsaved={status.kind !== 'saved'}
        {fileId}
        onleave={() => (leaving = true)}
      />
      <button
        type="button"
        class="mode icon-only"
        aria-pressed={rightOpen}
        title={rightOpen ? t('收合右側欄（反向連結、大綱）') : t('展開右側欄（反向連結、大綱）')}
        aria-label={rightOpen ? t('收合右側欄') : t('展開右側欄')}
        onmousedown={(event) => event.preventDefault()}
        onclick={toggleRight}
      >
        <PanelRight size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {#if narrow}
        <!-- 手機：回首頁、主題、命令面板、登出收在這裡，標題列才放得下筆記名稱 -->
        <button
          type="button"
          class="mode icon-only"
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          title={t('更多')}
          aria-label={t('更多')}
          onmousedown={(event) => {
            event.preventDefault();
            if (moreOpen) event.stopPropagation();
          }}
          onclick={() => (moreOpen = !moreOpen)}
        >
          <Ellipsis size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {/if}
    </header>

    <div class="workspace">
    {#if vault && sidebarOpen}
      <aside
        class="sidebar left"
        style:width="{sidebarWidth}px"
        aria-label={t('左側欄')}
        ontouchstart={onDrawerTouchStart}
        ontouchend={(event) => onDrawerTouchEnd(event, 'left')}
      >
        <div class="side-tabs" role="tablist" aria-label={t('左側欄')} use:roving={{ selector: '[role=tab]' }}>
          <button
            type="button"
            class="side-tab"
            role="tab"
            aria-selected={leftTab === 'files'}
            title={t('檔案')}
            aria-label={t('檔案')}
            onclick={() => setLeftTab('files')}
          >
            <Folder size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            class="side-tab"
            role="tab"
            aria-selected={leftTab === 'search'}
            title={t('搜尋（Ctrl+Shift+F）')}
            aria-label={t('搜尋')}
            onclick={openSearch}
          >
            <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            class="side-tab"
            role="tab"
            aria-selected={leftTab === 'bookmarks'}
            title={t('書籤（Obsidian 的書籤，只能看）')}
            aria-label={t('書籤')}
            onclick={() => setLeftTab('bookmarks')}
          >
            <Bookmark size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {#if leftTab === 'bookmarks'}
          <BookmarksPane
            items={bookmarks.items}
            status={bookmarkStatus}
            files={treeFiles}
            onopenfile={(file, jump, newTab) => void openFile(file, newTab, jump)}
            onfolder={(path) => void revealFolder(path)}
            onsearch={(query) => {
              searchQuery = query;
              openSearch();
            }}
          />
        {:else if leftTab === 'search'}
          <SearchPane
            files={treeFiles}
            {contents}
            metas={indexState?.metas ?? new Map()}
            bind:query={searchQuery}
            focusToken={searchFocus}
            onopen={(file, line, newTab) => void openFile(file, newTab, line === null ? null : { heading: null, block: null, line })}
          />
        {:else if treeRoot}
          <FileTree
            root={treeRoot}
            vaultName={vault.name}
            activeId={fileId || null}
            {expanded}
            ontoggle={toggleFolder}
            oncollapseall={collapseAll}
            onopen={(file, newTab) => void openFile(file, newTab)}
            oncreate={createInTree}
            showAll={showAllFiles}
            ontoggleshowall={() => {
              showAllFiles = !showAllFiles;
              prefs.showAllFiles = showAllFiles;
            }}
          />
        {:else}
          <p class="sidebar-status muted">{vaultStatus === 'error' ? t('檔案清單讀取失敗') : t('正在讀取檔案清單…')}</p>
        {/if}
      </aside>
      <!-- 可聚焦的分隔線（ARIA window splitter）：拖曳或左右方向鍵調整寬度 -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('調整左側欄寬度')}
        aria-valuenow={sidebarWidth}
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={MAX_SIDEBAR_WIDTH}
        tabindex="0"
        onpointerdown={startResize}
        onkeydown={resizeByKey}
      ></div>
    {/if}
    {#if narrow && (sidebarOpen || rightOpen)}
      <!-- 窄螢幕的抽屜遮罩：點一下收起側欄（鍵盤使用者用標題列的側欄按鈕或 Ctrl+\） -->
      <button type="button" class="drawer-scrim" tabindex="-1" aria-label={t('收起側欄')} onclick={closeDrawers}></button>
    {/if}
    <div class="main">
    {#if mode !== 'reading' && !browsing && !narrow && toolbarVisible && !focusMode}
      <Toolbar {view} disabled={locked} layout={toolbarLayouts.desktop} onhide={() => setToolbarVisible(false)} />
    {/if}

    {#if readOnlyReason}
      <div class="banner"><Lock size={16} aria-hidden="true" /><p>{READ_ONLY_TEXT[readOnlyReason]}</p></div>
    {:else if status.kind === 'draft' && restoredAt}
      <div class="banner warning" role="alert">
        <History size={16} aria-hidden="true" />
        <p>
          {#if fileId}
            {t('這篇筆記有上次還沒存回 Drive 的修改（{0}，存在這台電腦上），已經還原在下方；Drive 上的版本在那之後沒有變動。要存回 Drive 嗎？直接繼續編輯也會存回。', formatDateTime(restoredAt))}
          {:else}
            {t('這篇新筆記有上次打好、但還沒在 Drive 建立的內容（{0}，存在這台電腦上），已經還原在下方。要在 Drive 建立這篇筆記嗎？直接繼續編輯也會建立。', formatDateTime(restoredAt))}
          {/if}
        </p>
        <div class="actions">
          <button type="button" class="text-button" disabled={resolving} onclick={uploadDraft}>
            {fileId ? t('存回 Drive') : t('建立筆記')}
          </button>
          <button type="button" class="text-button" disabled={resolving} onclick={discardDraft}>
            {confirmDiscard ? t('確定捨棄？') : t('捨棄這些修改')}
          </button>
        </div>
      </div>
    {:else if status.kind === 'conflict'}
      <div class="banner danger" role="alert">
        <TriangleAlert size={16} aria-hidden="true" />
        <p>
          {#if restoredAt}
            {t('這篇筆記有上次還沒存回 Drive 的修改（{0}），已經還原在下方；但 Drive 上的版本在那之後被別的裝置改過了。為了不覆蓋任何一邊，已暫停自動儲存。', formatDateTime(restoredAt))}
          {:else}
            {t('這篇筆記在你開啟之後，被別的裝置改過了。為了不覆蓋任何一邊，已暫停自動儲存；你的修改都還在這個頁面上。')}
          {/if}<!-- 中文句子之間不留空白 -->{t('比對兩個版本後，再決定要保留哪一個或手動合併。')}
        </p>
        <div class="actions">
          <button type="button" class="text-button" disabled={resolving} onclick={openCompare}>
            {resolving ? t('正在下載 Drive 上的版本…') : t('比對兩個版本')}
          </button>
        </div>
      </div>
    {:else if status.kind === 'blocked'}
      <div class="banner danger" role="alert">
        <TriangleAlert size={16} aria-hidden="true" />
        <p>{status.message}</p>
      </div>
    {:else if status.kind === 'confirm'}
      <div class="banner warning" role="alert">
        <TriangleAlert size={16} aria-hidden="true" />
        <p>
          {t('{0}已暫停自動儲存；如果是不小心刪掉的，按 Ctrl+Z 復原即可。', status.reason === 'emptied'
            ? t('這次修改會把筆記存成空白。')
            : t('這次修改會刪掉約 {0}% 的內容。', Math.round(status.removedRatio * 100)))}
        </p>
        <div class="actions">
          <button type="button" class="text-button" onclick={() => autosave?.confirmAndSave()}>{t('確定要存回 Drive')}</button>
        </div>
      </div>
    {:else if status.kind === 'unauthorized'}
      <div class="banner danger" role="alert">
        <TriangleAlert size={16} aria-hidden="true" />
        <p>{t('登入已過期（約一小時會過期一次），已暫停自動儲存。重新登入不會離開這個頁面，你的修改都還在。')}</p>
        <div class="actions">
          <button type="button" class="text-button" disabled={resolving} onclick={reauth}>{t('重新登入')}</button>
        </div>
      </div>
    {:else if protectedFile}
      <div class="banner">
        <Lock size={16} aria-hidden="true" />
        <p>{t('這是 Obsidian 設定資料夾（.obsidian）裡的檔案。為了不影響 Obsidian，只能唯讀開啟。')}</p>
      </div>
    {:else if otherTab}
      <div class="banner">
        <Lock size={16} aria-hidden="true" />
        <p>
          {otherTab === 'opened'
            ? t('這篇筆記已在另一個分頁編輯中，這裡先以唯讀顯示，避免兩個分頁互相覆蓋。')
            : t('已改在另一個分頁編輯這篇筆記，這裡改成唯讀；這裡之前的修改會照常存回 Drive。')}
        </p>
        <div class="actions">
          <button type="button" class="text-button" onclick={editHere}>{t('改在這裡編輯')}</button>
        </div>
      </div>
    {:else if readOnlyMode}
      <div class="banner">
        <Lock size={16} aria-hidden="true" />
        <p>
          {t('唯讀模式：只能瀏覽，不會寫入 Drive。')}{#if hiddenDraft}{t('這台電腦上有這篇筆記還沒上傳的修改，關閉唯讀模式後重新開啟這篇筆記即可處理。')}{/if}
        </p>
        <div class="actions">
          <button type="button" class="text-button" onclick={toggleReadOnlyMode}>{t('關閉唯讀模式')}</button>
        </div>
      </div>
    {:else if mixedLineEndings && format}
      <div class="banner">
        <p>
          {t('這個檔案混用了不同的換行字元。存檔時整份檔案會統一成 {0}，沒修改的行的換行字元也可能改變（內容不受影響）。', format.lineEnding === '\r\n' ? 'CRLF' : format.lineEnding === '\r' ? 'CR' : 'LF')}
        </p>
      </div>
    {/if}
    {#if resolveError}<p class="resolve-error" role="alert">{resolveError}</p>{/if}
    {#if pendingUpload}
      <div class="banner" class:danger={pendingUpload.reason === 'failed'} role="alert">
        <TriangleAlert size={16} aria-hidden="true" />
        <p>
          {#if pendingUpload.reason === 'folder'}
            {t('Obsidian 設定的附件資料夾「{0}」還不存在。要在 Drive 建立這個資料夾，再上傳 {1} 個檔案嗎？', pendingUpload.folder || t('（根目錄）'), pendingUpload.files.length)}
          {:else}
            {t('有 {0} 個附件沒有上傳成功（{1}）。筆記內容沒有改變，可以重試。', pendingUpload.files.length, pendingUpload.message)}
          {/if}
        </p>
        <div class="actions">
          <button type="button" class="text-button" onclick={() => pendingUpload && void uploadFiles(pendingUpload.files, pendingUpload.at, true)}>
            {pendingUpload.reason === 'folder' ? t('建立資料夾並上傳') : t('重試')}
          </button>
          <button type="button" class="text-button" onclick={cancelUpload}>{t('取消')}</button>
        </div>
      </div>
    {/if}

    {#if browsing}
      <!-- 只開 vault（F-OPEN-10）：還沒選筆記 -->
      <section class="welcome" aria-label={t('歡迎')} tabindex="-1" bind:this={welcome}>
        <h2>{vault?.name ?? t('正在開啟 vault…')}</h2>
        <p class="muted">
          {vaultStatus === 'error'
            ? t('讀取 vault 的檔案清單失敗，請重新整理頁面再試。')
            : touch
              ? t('從左側的檔案樹選一篇筆記，或點上方的搜尋圖示用名稱快速開啟。')
              : t('從左側的檔案樹選一篇筆記，或按 Ctrl+O 用名稱快速開啟。')}
        </p>
        {#if vault}
          <div class="welcome-actions">
            <button type="button" class="text-button" disabled={vaultStatus !== 'ready'} onclick={() => (switcherOpen = true)}>
              <Search size={16} strokeWidth={1.75} aria-hidden="true" />{t('快速開啟筆記{0}', touch ? '' : t('（Ctrl+O）'))}
            </button>
            {#if !sidebarOpen}
              <button type="button" class="text-button" onclick={toggleSidebar}>
                <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />{t('顯示檔案樹')}
              </button>
            {/if}
          </div>
          {#if recentFiles.length > 0}
            <!-- 最近開過的筆記：點一下就打開（Ctrl＋點擊開在新分頁） -->
            <section class="welcome-recent" aria-labelledby="welcome-recent-title">
              <h3 id="welcome-recent-title">{t('最近開過')}</h3>
              <ul>
                {#each recentFiles as file (file.id)}
                  <li>
                    <button type="button" title={fileTooltip(file)} onclick={(event) => void openFile(file, event.ctrlKey || event.metaKey)}>
                      <FileText size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span class="recent-name">{stripMd(file.name)}</span>
                      {#if folderOf(file.path)}<span class="recent-folder">{folderOf(file.path)}</span>{/if}
                    </button>
                  </li>
                {/each}
              </ul>
            </section>
          {/if}
          <!-- 常用快捷鍵（第一次進來就看得到；最後一項是 Ctrl+/ 看全部） -->
          <ul class="welcome-keys" aria-label={t('常用快捷鍵')}>
            {#each WELCOME_SHORTCUTS as item (item.label)}
              <li>
                <span class="combo">{#each item.keys as key, index (index)}{#if index > 0}<span class="plus" aria-hidden="true">+</span>{/if}<kbd>{key}</kbd>{/each}</span>
                <span>{item.label}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {:else}
      <div class="editor" class:full-width={!readableWidth} bind:this={editorHost}></div>
      {#if draggingFiles && !locked && fileId && vault}
        <!-- 拖曳檔案的提示：不擋滑鼠事件，檔案照樣放到編輯器（放在哪裡就插在哪裡） -->
        <div class="drop-hint" aria-hidden="true">
          <p>{t('放開以插入附件')}<small>{t('上傳到 Obsidian 設定的附件資料夾，並在放下的位置插入連結')}</small></p>
        </div>
      {/if}
      {#if narrow && mode === 'reading' && !locked}
        <!-- 手機先用閱讀模式開啟（F-UI-5）：點這裡才開始編輯 -->
        <button type="button" class="edit-fab" onclick={startEditing}>
          <PencilLine size={18} strokeWidth={1.75} aria-hidden="true" />{t('編輯')}
        </button>
      {/if}
    {/if}
    </div>
    {#if rightOpen}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('調整右側欄寬度')}
        aria-valuenow={rightWidth}
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={MAX_SIDEBAR_WIDTH}
        tabindex="0"
        onpointerdown={(event) => startResize(event, 'right')}
        onkeydown={(event) => resizeByKey(event, 'right')}
      ></div>
      <aside
        class="sidebar right"
        style:width="{rightWidth}px"
        aria-label={t('右側欄')}
        ontouchstart={onDrawerTouchStart}
        ontouchend={(event) => onDrawerTouchEnd(event, 'right')}
      >
        <RightSidebar
          tab={rightTab}
          ontab={setRightTab}
          backlinks={backlinkView}
          {unlinkedOpen}
          ontoggleunlinked={() => (unlinkedOpen = !unlinkedOpen)}
          onmention={openMention}
          {outline}
          {activeHeading}
          onheading={jumpToHeading}
          {properties}
          noNote={browsing}
          oneditsource={() => {
            if (mode !== 'source') setMode('source');
            view?.focus();
          }}
        />
      </aside>
    {/if}
    </div>

    {#if moreOpen && narrow}
      <MobilePopover label={t('更多')} onclose={() => (moreOpen = false)}>
        <a
          class="item"
          href="/"
          onclick={(event) => {
            event.preventDefault();
            moreOpen = false;
            void goHome();
          }}
        >
          <House size={18} strokeWidth={1.75} aria-hidden="true" />{t('回首頁')}
        </a>
        <button type="button" class="item" onclick={() => ((moreOpen = false), (themeMenuOpen = true))}>
          <SunMoon size={18} strokeWidth={1.75} aria-hidden="true" />{t('主題、語言與字體大小')}
        </button>
        <button type="button" class="item" onclick={() => ((moreOpen = false), (switcherOpen = false), (paletteOpen = true))}>
          <Command size={18} strokeWidth={1.75} aria-hidden="true" />{t('命令面板')}
        </button>
        <button type="button" class="item" onclick={() => ((moreOpen = false), void signOut?.openDialog())}>
          <LogOut size={18} strokeWidth={1.75} aria-hidden="true" />{t('登出並清除本機資料')}
        </button>
        <a class="item sponsor-item" href={sponsorUrl()} target="_blank" rel="noopener noreferrer" onclick={() => (moreOpen = false)}>
          <Coffee size={18} strokeWidth={2} aria-hidden="true" />{t('請我喝杯咖啡')}
        </a>
      </MobilePopover>
    {/if}

    {#if tabListOpen && narrow}
      <MobilePopover label={t('已開啟的筆記')} onclose={() => (tabListOpen = false)}>
        <ul class="tab-list">
          {#each shownTabs as tab (tab.id)}
            {@const active = tab.id === (fileId || NEW_TAB)}
            <li>
              <button
                type="button"
                class="item"
                class:active
                aria-current={active ? 'page' : undefined}
                onclick={() => {
                  tabListOpen = false;
                  selectTab(tab);
                }}
              >
                <FileText size={18} strokeWidth={1.75} aria-hidden="true" /><span class="tab-name">{tab.title}</span>
              </button>
              {#if shownTabs.length > 1}
                <button
                  type="button"
                  class="tab-close"
                  aria-label={t('關閉「{0}」', tab.title)}
                  title={t('關閉')}
                  onclick={() => {
                    if (active) tabListOpen = false;
                    closeTabItem(tab);
                  }}
                >
                  <X size={16} strokeWidth={1.75} aria-hidden="true" />
                </button>
              {/if}
            </li>
          {/each}
        </ul>
        <button type="button" class="item" onclick={() => ((tabListOpen = false), openSwitcher())}>
          <FileSearch size={18} strokeWidth={1.75} aria-hidden="true" />{t('開啟其他筆記…')}
        </button>
      </MobilePopover>
    {/if}

    {#if statusDetailsOpen && narrow}
      <MobilePopover label={t('詳細資訊')} place="bottom" onclose={() => (statusDetailsOpen = false)}>
        <div class="status-details">
          {@render statusExtras()}
        </div>
      </MobilePopover>
    {/if}

    {#if themeMenuOpen}
      <ThemeMenu
        {theme}
        noteSize={noteFontSize}
        uiSize={uiFontSize}
        {mobileReading}
        onmobilereading={setMobileReading}
        {readableWidth}
        toolbarVisible={narrow ? null : toolbarVisible}
        onreadablewidth={setReadableWidth}
        ontoolbar={setToolbarVisible}
        oncustomizetoolbar={() => {
          themeMenuOpen = false;
          toolbarCustomizerOpen = true;
        }}
        ontheme={setTheme}
        onlanguage={changeLanguage}
        onnotesize={(size) => setFontSizes(size, uiFontSize)}
        onuisize={(size) => setFontSizes(noteFontSize, size)}
        onclose={() => (themeMenuOpen = false)}
      />
    {/if}

    {#if vaultMenuOpen && vault}
      <VaultMenu vaults={recentVaults} currentId={vault.id} onopen={(item) => void switchVault(item)} onremove={removeVault} onclose={() => (vaultMenuOpen = false)} />
    {/if}

    {#if pickVault}
      <DrivePicker
        mode="vault"
        browser={createDriveBrowser(drive)}
        start={pickVault}
        hint={t('選擇這篇筆記所屬的 vault 根目錄（這篇筆記所在的資料夾，或它的任何一個上層資料夾）。')}
        onpickvault={chooseVaultForNote}
        onclose={() => ((pickVault = null), view?.focus())}
      />
    {/if}

    {#if toolbarCustomizerOpen}
      <ToolbarCustomizer
        device={narrow ? 'mobile' : 'desktop'}
        layout={narrow ? toolbarLayouts.mobile : toolbarLayouts.desktop}
        onchange={(layout) => setToolbarLayout(narrow ? 'mobile' : 'desktop', layout)}
        onclose={() => {
          toolbarCustomizerOpen = false;
          // 手機上不搶焦點：焦點回到編輯器會彈出鍵盤
          if (!narrow) view?.focus();
        }}
      />
    {/if}

    {#if shortcutsOpen}
      <ShortcutsDialog onclose={() => ((shortcutsOpen = false), view?.focus())} />
    {/if}

    {#if opLogOpen}
      <OpLogPanel {fileId} onclose={() => (opLogOpen = false)} />
    {/if}

    {#if paletteOpen}
      <CommandPalette
        commands={paletteCommands()}
        recent={recentCommands}
        onrun={runCommand}
        onclose={() => ((paletteOpen = false), view?.focus())}
      />
    {/if}

    {#if templatePickerOpen && vault}
      <QuickSwitcher
        files={templateFiles(treeFiles, templateSettings)}
        aliases={[]}
        recent={[]}
        label={t('插入範本')}
        placeholder={t('輸入範本名稱')}
        onopen={(file) => void insertTemplate(file)}
        oncreate={() => t('範本資料夾「{0}」裡沒有這個範本', templateSettings.folder ?? '')}
        onclose={() => ((templatePickerOpen = false), view?.focus())}
      />
    {/if}

    {#if switcherOpen && vault}
      <QuickSwitcher
        files={treeFiles}
        aliases={aliasEntries}
        recent={recentIds}
        onopen={(file, newTab) => {
          switcherOpen = false;
          if (newTab) void openFile(file, true);
          else if (file.id === fileId) view?.focus();
          else void openFile(file, false);
        }}
        oncreate={createFromSwitcher}
        onclose={closeSwitcher}
      />
    {/if}

    {#if rescued !== null}
      <div class="notice rescue" role="status">
        <p>{t('已改用 Drive 上的版本。你剛才的修改還留在這個頁面，關閉分頁之前都可以找回。')}</p>
        <div class="actions">
          <button type="button" class="text-button" onclick={restoreRescued}>{t('找回我的修改')}</button>
          <button type="button" class="text-button" onclick={() => (rescued = null)}>{t('不用了')}</button>
        </div>
      </div>
    {:else if notice}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <p class="notice" role="status" onmouseenter={holdNotice} onmouseleave={() => showNotice(notice, 3000)}>{notice}</p>
    {/if}

    {#if compare}
      <ConflictDialog
        mine={compare.mine}
        theirs={compare.remote.text}
        remoteTime={compare.remote.meta.modifiedTime ? new Date(compare.remote.meta.modifiedTime) : null}
        busy={resolving}
        error={resolveError}
        onkeepmine={keepMine}
        ontakeremote={takeCompared}
        onmerge={useMerged}
        onclose={() => (compare = null)}
      />
    {/if}

    <footer class="statusbar">
      {#if browsing}
        <!-- 只開 vault、還沒有筆記：沒有「存檔」可言，不顯示「已儲存」以免誤會（操作記錄仍可從命令面板開啟） -->
        <span class="muted no-note"><FileText size={14} strokeWidth={1.75} aria-hidden="true" />{t('沒有開啟筆記')}</span>
      {:else}
      <button
        type="button"
        class="safety"
        aria-haspopup="dialog"
        aria-expanded={opLogOpen}
        title={t('點一下查看操作記錄：MD-Editor 對 Drive 做過的寫入')}
        onclick={() => (opLogOpen = !opLogOpen)}
        onmousedown={(event) => opLogOpen && event.stopPropagation()}
      >
        <SafetyStatus {status} readOnly={locked} {lastSavedAt} localDraft={draftOk} />
      </button>
      {/if}
      {#if narrow}
        {#if uploading > 0 || indexProgress}
          <span class="muted indexing" title={uploading > 0 ? t('正在上傳貼上的附件') : t('在背景建立 vault 索引，不影響編輯')}>
            <LoaderCircle size={14} aria-hidden="true" /><span class="sr-only">{uploading > 0 ? t('上傳附件中') : t('索引中')}</span>
          </span>
        {/if}
        <button
          type="button"
          class="details-button"
          aria-haspopup="dialog"
          aria-expanded={statusDetailsOpen}
          aria-label={t('詳細資訊（vault、字數、索引進度）')}
          title={t('詳細資訊')}
          onmousedown={(event) => statusDetailsOpen && event.stopPropagation()}
          onclick={() => (statusDetailsOpen = !statusDetailsOpen)}
        >
          <Info size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {:else}
        {@render statusExtras()}
      {/if}
      <!-- 快捷鍵一覽：隨時查得到（Ctrl+/ 也能打開）；觸控裝置沒有實體鍵盤，不顯示 -->
      {#if !touch && !narrow}
      <button
        type="button"
        class="keys-button"
        aria-haspopup="dialog"
        aria-expanded={shortcutsOpen}
        aria-label={t('快捷鍵一覽')}
        title={t('快捷鍵一覽（{0}）', SHORTCUTS_KEY)}
        onclick={() => (shortcutsOpen = true)}
      >
        <Keyboard size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {/if}
    </footer>

    {#if focusMode}
      <!-- 專注模式只留筆記，但安全狀態仍然看得到（招牌設計，存檔有問題時不能藏起來） -->
      <div class="focus-bar">
        {#if !browsing}<SafetyStatus {status} readOnly={locked} {lastSavedAt} localDraft={draftOk} />{/if}
        <button type="button" class="focus-exit" title={t('離開專注模式（Ctrl+Alt+F）')} onclick={() => setFocusMode(false)}>
          <Minimize size={14} strokeWidth={1.75} aria-hidden="true" />{t('離開專注模式')}
        </button>
      </div>
    {/if}

    {#if narrow && editing && mode !== 'reading' && !browsing}
      <!-- 手機版格式工具列：在最底部，螢幕鍵盤開著時就貼在鍵盤上方（F-UI-5） -->
      <Toolbar {view} disabled={locked} mobile layout={toolbarLayouts.mobile} />
    {/if}
  </div>
{/if}

<style>
  .center {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 0.75rem;
    height: 100%;
    padding: 1.5rem;
    text-align: center;
  }

  .muted {
    color: var(--text-muted);
  }

  p {
    margin: 0;
  }

  /* 跳到編輯區：平常移到畫面外，取得焦點時出現在左上角 */
  .skip-link {
    position: absolute;
    top: 4px;
    left: 4px;
    z-index: 50;
    padding: 6px 12px;
    border: 1px solid var(--interactive-accent);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    transform: translateY(-200%);
  }

  .skip-link:focus-visible {
    transform: none;
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  .welcome:focus {
    outline: none;
  }

  /* 避開瀏海與橫放時左右的圓角（viewport-fit=cover，電腦上這些值都是 0）；底部的手勢列由狀態列留白 */
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }

  /* 左側欄＋主要區域（工具列、提示列、編輯區） */
  .workspace {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .sidebar {
    flex: none;
    min-width: 0;
    overflow: hidden;
    background: var(--background-secondary);
  }

  .sidebar.left {
    display: flex;
    flex-direction: column;
  }

  .side-tabs {
    display: flex;
    gap: 2px;
    padding: 4px 6px;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .side-tab {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .side-tab:hover,
  .side-tab[aria-selected='true'] {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .sidebar.left > :global(:last-child) {
    flex: 1;
    min-height: 0;
  }

  .sidebar-status {
    margin: 12px;
    font-size: 0.8125rem;
  }

  /* 分隔線：1px 細線，滑鼠移上去或鍵盤焦點時加粗成深青，可以拖曳 */
  .resizer {
    flex: none;
    width: 5px;
    margin: 0 -2px;
    z-index: 1;
    background: linear-gradient(var(--background-modifier-border), var(--background-modifier-border)) center / 1px 100% no-repeat;
    cursor: col-resize;
    touch-action: none;
    transition: background-size 150ms ease-out;
  }

  .resizer:hover,
  .resizer:focus-visible {
    outline: none;
    background-image: linear-gradient(var(--interactive-accent), var(--interactive-accent));
    background-size: 3px 100%;
  }

  @media (prefers-reduced-motion: reduce) {
    .resizer {
      transition: none;
    }
  }

  .main {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  /* 手機閱讀模式的「編輯」按鈕：浮在筆記右下角，用強調色，一眼看得到 */
  .edit-fab {
    position: absolute;
    right: 16px;
    bottom: 16px;
    z-index: 4;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 48px;
    padding: 0 20px 0 16px;
    border: 0;
    border-radius: 24px;
    background: var(--interactive-accent);
    box-shadow: var(--shadow-overlay);
    color: var(--text-on-accent);
    font: inherit;
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
  }

  .edit-fab:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 3px;
  }

  /* 手機標題列的筆記名稱：點一下列出開啟的筆記 */
  .note-title {
    display: inline-flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
    min-height: 44px;
    padding: 0 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }

  .note-title .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .note-title :global(svg) {
    flex: none;
    color: var(--text-muted);
  }

  .tab-count {
    flex: none;
    min-width: 1.4em;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--background-modifier-hover);
    color: var(--text-muted);
    font-size: 0.75rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
    text-align: center;
  }

  .note-title:focus-visible,
  .details-button:focus-visible,
  .tab-close:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }

  /* 「已開啟的筆記」清單：目前這篇加粗並標上強調色；右邊是關閉按鈕 */
  .tab-list {
    margin: 0 0 4px;
    padding: 0 0 4px;
    border-bottom: 1px solid var(--background-modifier-border);
    list-style: none;
  }

  .tab-list li {
    display: flex;
    align-items: center;
  }

  .tab-list .item.active {
    color: var(--interactive-accent);
    font-weight: 600;
  }

  .tab-list .item.active :global(svg) {
    color: var(--interactive-accent);
  }

  .tab-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-close {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .tab-close:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  /* 狀態列「詳細資訊」面板：一項一列、靠左，文字可以換行 */
  .status-details {
    display: grid;
    gap: 2px;
    padding: 0 10px 8px;
    font-size: 0.875rem;
  }

  .status-details > * {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-height: 36px;
  }

  .status-details .vault {
    text-align: left;
    white-space: normal;
  }

  .status-details .vault-button {
    min-height: 40px;
    margin-left: -6px;
    text-align: left;
  }

  /* 狀態列的「詳細資訊」按鈕（手機） */
  .details-button {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-right: -10px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .details-button:hover,
  .details-button[aria-expanded='true'] {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  /* 窄螢幕的抽屜遮罩（只在抽屜開著時出現） */
  .drawer-scrim {
    position: absolute;
    inset: 0;
    z-index: 19;
    padding: 0;
    border: 0;
    background: var(--scrim-light);
    cursor: default;
  }

  /*
   * 窄螢幕（手機）：左右側欄蓋在內容上面當抽屜，筆記保留整個寬度；
   * 寬度不用電腦版拖曳記住的值（可能比手機還寬），固定最多 85% 畫面；不能拖曳調整
   */
  @media (max-width: 768px) {
    /*
     * 版面固定在「看得到的畫面」上（--viewport-height／--viewport-top 由 mobile.ts 隨螢幕鍵盤更新）：
     * iPhone 彈出鍵盤時版面不會自己縮小，不這樣做的話底部的工具列會被鍵盤蓋住
     */
    .shell {
      position: fixed;
      top: var(--viewport-top, 0px);
      right: 0;
      left: 0;
      height: var(--viewport-height, 100%);
    }

    .workspace {
      position: relative;
    }

    /* 短暫提示：手機上左右各留 8px，放在狀態列上方 */
    .notice {
      right: 8px;
      left: 8px;
      bottom: calc(env(safe-area-inset-bottom) + 56px);
      max-width: none;
    }

    .statusbar {
      gap: 8px;
      padding-right: calc(12px + env(safe-area-inset-right));
      padding-left: calc(12px + env(safe-area-inset-left));
    }

    .sidebar.left,
    .sidebar.right {
      position: absolute;
      top: 0;
      bottom: 0;
      z-index: 20;
      width: min(85vw, 320px) !important;
      box-shadow: var(--shadow-overlay);
    }

    .sidebar.left {
      left: 0;
    }

    .sidebar.right {
      right: 0;
    }

    .resizer {
      display: none;
    }

    /* 寫成 .shell .titlebar：這段在一般的 .titlebar 規則前面，要比它優先 */
    .shell .titlebar {
      gap: 2px;
      padding: 0 4px;
    }

    /* 標題列的按鈕只留圖示，讓分頁有位置；文字仍給螢幕閱讀器唸（按鈕也有 title 說明） */
    .titlebar .mode {
      flex: none;
      padding: 4px 6px;
      white-space: nowrap;
    }

    .titlebar .mode > span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }

  .titlebar {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-height: 40px;
    padding: 0 8px 0 16px;
    border-bottom: 1px solid var(--background-modifier-border);
    background: var(--background-secondary);
  }

  h1 {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 0.875rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mode {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .mode.icon-only {
    padding: 4px 6px;
  }

  /* 回首頁是連結（可以 Ctrl＋點擊開新分頁），外觀和旁邊的圖示按鈕一樣 */
  a.home-link {
    text-decoration: none;
  }

  .mode.on {
    color: var(--text-normal);
    background: var(--background-modifier-hover);
  }

  /* 被鎖成唯讀的說明（不是按鈕，不能切換） */
  .mode.locked {
    color: var(--text-normal);
    background: var(--background-modifier-hover);
    cursor: default;
  }

  .mode:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px 10px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--background-modifier-border);
    background: var(--background-secondary);
    font-size: 0.875rem;
  }

  .banner > :global(svg) {
    flex: none;
    margin-top: 3px;
  }

  .banner p {
    flex: 1 1 24rem;
  }

  .banner.warning > :global(svg) {
    color: var(--status-warning);
  }

  .banner.danger > :global(svg) {
    color: var(--status-danger);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .resolve-error {
    padding: 6px 16px;
    color: var(--status-danger);
    font-size: 0.875rem;
  }

  .text-button {
    padding: 4px 12px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    cursor: pointer;
  }

  .text-button:hover:not(:disabled) {
    border-color: var(--text-muted);
  }

  .text-button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .mode:focus-visible,
  .text-button:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  .editor {
    flex: 1;
    min-height: 0;
  }

  /* 取消限制行寬（F-THEME-6）：筆記佔滿整個寬度，左右留一點邊 */
  .editor.full-width :global(.cm-content) {
    max-width: none;
    padding-right: 2.5rem;
    padding-left: 2.5rem;
  }

  /* 拖曳檔案的提示：蓋在編輯區上、不擋滑鼠事件（檔案照樣放到編輯器） */
  .drop-hint {
    position: absolute;
    inset: 8px;
    z-index: 6;
    display: grid;
    place-items: center;
    border: 2px dashed var(--interactive-accent);
    border-radius: 8px;
    background: color-mix(in srgb, var(--background-primary) 80%, transparent);
    pointer-events: none;
  }

  .drop-hint p {
    display: grid;
    gap: 4px;
    color: var(--interactive-accent);
    font-size: 1rem;
    font-weight: 600;
    text-align: center;
  }

  .drop-hint small {
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 400;
  }

  /*
   * 專注模式（F-UI-15）：收起標題列、側欄、狀態列（工具列在程式裡就不顯示），只留筆記；
   * 提示列（衝突、草稿等）照樣顯示
   */
  .shell.focus .titlebar,
  .shell.focus .sidebar,
  .shell.focus .resizer,
  .shell.focus .drawer-scrim,
  .shell.focus .statusbar {
    display: none;
  }

  /* 專注模式右上角：安全狀態＋離開按鈕；平常淡淡的，滑鼠移上去才清楚 */
  .focus-bar {
    position: fixed;
    top: calc(8px + env(safe-area-inset-top));
    right: calc(16px + env(safe-area-inset-right));
    z-index: 15;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 4px 4px 10px;
    border-radius: 6px;
    background: var(--background-primary);
    color: var(--text-muted);
    font-size: 0.8125rem;
    opacity: 0.55;
    transition: opacity 150ms ease-out;
  }

  .focus-bar:hover,
  .focus-bar:focus-within {
    opacity: 1;
    box-shadow: var(--shadow-overlay);
  }

  .focus-exit {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 28px;
    padding: 0 8px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .focus-exit:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .focus-exit:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 1px;
  }

  @media (prefers-reduced-motion: reduce) {
    .focus-bar {
      transition: none;
    }
  }

  /* 歡迎畫面的「最近開過」：一篇一列，資料夾名稱淡一點、太長就省略 */
  .welcome-recent {
    width: min(26rem, 100%);
    margin-top: 1rem;
    text-align: left;
  }

  .welcome-recent h3 {
    margin: 0 0 4px 8px;
    color: var(--text-muted);
    font-size: 0.75rem;
    font-weight: 600;
  }

  .welcome-recent ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .welcome-recent button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 34px;
    padding: 4px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-align: left;
    cursor: pointer;
  }

  .welcome-recent button:hover {
    background: var(--background-modifier-hover);
  }

  .welcome-recent button:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }

  .welcome-recent button :global(svg) {
    flex: none;
    color: var(--text-muted);
  }

  .recent-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .recent-folder {
    flex-shrink: 1;
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    color: var(--text-faint);
    font-size: 0.75rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (pointer: coarse) {
    .welcome-recent button {
      min-height: 44px;
    }
  }

  .notice {
    position: fixed;
    right: 16px;
    bottom: 40px;
    z-index: 5;
    max-width: min(28rem, calc(100vw - 32px));
    padding: 8px 14px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
    font-size: 0.875rem;
  }

  .error-actions {
    display: flex;
    gap: 8px;
  }

  a.text-button {
    text-decoration: none;
  }

  /* 「找回我的修改」：和短暫提示同一個位置，但不會自動消失，要使用者按按鈕 */
  .notice.rescue {
    display: grid;
    gap: 8px;
  }

  .notice.rescue .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .count {
    font-variant-numeric: tabular-nums;
  }

  /* 安全狀態可以點（打開操作記錄），外觀維持狀態列的文字，只在滑鼠移上去時加底色 */
  .safety {
    display: inline-flex;
    align-items: center;
    margin: 0 0 0 -6px;
    padding: 2px 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .safety:hover,
  .safety[aria-expanded='true'] {
    background: var(--background-modifier-hover);
  }

  /* 狀態列中間的 vault 名稱：點一下切換 vault（F-VAULT-3） */
  .vault-button {
    padding: 2px 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .vault-button:hover,
  .vault-button[aria-expanded='true'] {
    background: var(--background-modifier-hover);
  }

  /* 只開 vault 時，狀態列左邊的「沒有開啟筆記」：和安全狀態同樣的位置與圖示大小 */
  .no-note {
    display: inline-flex;
    margin-left: -6px;
    align-items: center;
    gap: 6px;
    padding: 2px 6px;
  }

  /* 單檔模式的「指定 vault…」（F-OPEN-6）：強調色，讓人看得出可以按 */
  .vault-button.pick {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 6px;
    color: var(--text-accent);
  }

  /* 只開 vault 時的歡迎畫面（F-OPEN-10） */
  .welcome {
    display: grid;
    flex: 1;
    /* safe：內容比畫面高時從上面排起，不會往上超出被標題列蓋住 */
    align-content: safe center;
    justify-items: center;
    gap: 0.75rem;
    min-width: 0;
    overflow: auto;
    min-height: 0;
    padding: 2rem 16px;
    text-align: center;
    /* 手機上開著左側欄時寬度很窄：長的 vault 名稱、按鈕文字可以斷行，不撐出橫向捲軸 */
    overflow-wrap: anywhere;
  }

  .welcome h2 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 600;
  }

  .welcome-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 0.5rem;
  }

  .welcome-actions .text-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    max-width: 100%;
    white-space: normal;
  }

  /* 歡迎畫面的常用快捷鍵：鍵帽在左、說明在右，窄螢幕自動換行 */
  .welcome-keys {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px 20px;
    margin: 1rem 0 0;
    padding: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    list-style: none;
  }

  /* 很窄時（例如手機上開著左側欄）鍵帽和說明可以分兩行，不超出畫面 */
  .welcome-keys li {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 2px 6px;
    max-width: 100%;
  }

  /* 手機（窄螢幕、觸控）通常沒有實體鍵盤：不列快捷鍵 */
  @media (max-width: 600px), (pointer: coarse) {
    .welcome-keys {
      display: none;
    }
  }

  .welcome-keys .combo {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  .welcome-keys .plus {
    color: var(--text-faint);
    font-size: 0.75rem;
  }

  .welcome-keys kbd {
    min-width: 1.5em;
    padding: 1px 5px;
    border: 1px solid var(--background-modifier-border);
    border-bottom-width: 2px;
    border-radius: 4px;
    background: var(--background-secondary);
    color: var(--text-normal);
    font-family: var(--font-interface);
    font-size: 0.75rem;
    text-align: center;
  }

  /* 狀態列最右邊的快捷鍵按鈕：平常低調，滑鼠移上去才加底色 */
  /* 手機「更多」選單的贊助項目：咖啡色底，和其他項目分得開 */
  .shell :global(.item.sponsor-item),
  .shell :global(.item.sponsor-item > svg) {
    background: var(--sponsor-background);
    color: var(--sponsor-text);
    font-weight: 600;
  }

  .keys-button {
    display: inline-grid;
    flex-shrink: 0;
    place-items: center;
    width: 24px;
    height: 22px;
    margin-right: -6px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .keys-button:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  /* 索引進度：數字用等寬數字，變動時不跳動；旋轉圖示遵守「減少動態效果」 */
  .indexing {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .indexing :global(svg) {
    animation: index-spin 1.2s linear infinite;
  }

  @keyframes index-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .indexing :global(svg) {
      animation: none;
    }
  }

  .vault {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 底部留出 iPhone 的手勢列；手機正在打字時（螢幕鍵盤開著、工具列在最底下）不用留 */
  .statusbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 28px;
    padding: 0 16px env(safe-area-inset-bottom);
    border-top: 1px solid var(--background-modifier-border);
    background: var(--background-secondary);
    font-size: 0.8125rem;
  }

  .shell.editing .statusbar {
    padding-bottom: 0;
  }

  /*
   * 觸控裝置（手機、平板）：按鈕放大到 44px（手指的建議點擊尺寸），點得準；
   * 電腦用滑鼠時維持原本的大小
   */
  @media (pointer: coarse) {
    .titlebar {
      min-height: 48px;
    }

    .mode {
      justify-content: center;
      min-width: 44px;
      min-height: 44px;
    }

    .side-tab {
      width: 44px;
      height: 44px;
    }

    .statusbar {
      min-height: 44px;
    }

    .safety,
    .vault-button {
      min-height: 40px;
    }
  }
</style>
