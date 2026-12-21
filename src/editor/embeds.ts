/**
 * 即時預覽中的嵌入（規格書 F-ATT-1～F-ATT-4）：
 * - 圖片：`![[圖片.png]]`、`![[圖片.png|300]]`、`![[圖片.png|300x200]]`、`![](路徑/圖片.png)`、外部圖片網址
 *   vault 裡的圖片透過 Drive API 下載（嵌入來源由編輯器主畫面提供，含本機快取）；只有畫面上看得到的才會下載
 * - 筆記：`![[其他筆記]]`、`![[其他筆記#標題]]`、`![[其他筆記#^區塊]]`，以唯讀的內嵌框顯示，點標題開啟原筆記；
 *   最多 3 層，循環嵌入會停下來並說明
 * - 其他附件（PDF 等）：顯示檔名，點擊在新分頁用 Drive 開啟
 * 游標所在的那一行顯示原文（和其他即時預覽語法一樣）。只顯示，從不改寫原文。
 */
import { t } from '../i18n';
import { syntaxTree } from '@codemirror/language';
import { EditorState, Facet, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, hoverTooltip, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { isMarkdownName, nameKey } from '../vault/filename';
import { stripMd } from '../vault/resolve';
import { isExternalUrl, type NoteTarget, parseMarkdownPath, parseWikiLink } from './link-syntax';
import { ignoreSelection, linkStatus, livePreview, livePreviewTheme } from './live-preview';
import { linkAt } from './links';
import { obsidianMarkdown } from './markdown-ext';

export type EmbedKind = 'image' | 'note' | 'pdf' | 'audio' | 'video' | 'other';

export interface EmbedFile {
  id: string;
  name: string;
  path: string;
  kind: EmbedKind;
}

/** 嵌入的來源：解析目標、下載圖片與筆記、開啟檔案（由編輯器主畫面提供，用 vault 索引與 Drive） */
export interface EmbedSource {
  resolve: (target: NoteTarget, markdown: boolean) => EmbedFile | null;
  /** 圖片的網址（blob URL） */
  image: (file: EmbedFile) => Promise<string>;
  /** 筆記的文字 */
  note: (file: EmbedFile) => Promise<string>;
  open: (file: EmbedFile, target: NoteTarget, newTab: boolean) => void;
}

export const embedSource = Facet.define<EmbedSource, EmbedSource | null>({ combine: (values) => values.at(-1) ?? null });

/** 巢狀嵌入的深度與經過的筆記（防止循環） */
export const embedContext = Facet.define<{ depth: number; chain: readonly string[] }, { depth: number; chain: readonly string[] }>({
  combine: (values) => values.at(-1) ?? { depth: 0, chain: [] },
});

const MAX_DEPTH = 3;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

/** 圖片副檔名 → MIME 類型（和 IMAGE_EXT 同一組） */
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

/**
 * 嵌入圖片的 MIME 類型：一律依副檔名決定，不採用 Drive 上記錄的類型（2026-11-02 安全性審查）。
 * Drive 的類型是上傳的人自己填的：別人分享的 vault 裡，名為「圖.png」的檔案可以標成 text/html，
 * 做成 blob 網址後，在圖片上按右鍵「在新分頁開啟」就會以本網站的身分顯示成網頁（可以做假的登入頁）。
 * 不是圖片副檔名時回傳 application/octet-stream（瀏覽器只會下載，不會顯示）。
 */
export function imageMimeType(name: string): string {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return IMAGE_MIME[ext] ?? 'application/octet-stream';
}

export function embedKindOf(name: string): EmbedKind {
  if (isMarkdownName(name) || !/\.[^./]+$/.test(name)) return 'note';
  if (IMAGE_EXT.test(name)) return 'image';
  if (/\.pdf$/i.test(name)) return 'pdf';
  if (/\.(mp3|wav|m4a|ogg|oga|flac|aac)$/i.test(name)) return 'audio';
  if (/\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(name)) return 'video';
  return 'other';
}

/** `|300`、`|300x200` 的寬高；不是數字時回傳 null（是一般的別名） */
export function parseSize(text: string | null): { width: number; height: number | null } | null {
  const match = /^\s*(\d+)(?:\s*x\s*(\d+))?\s*$/.exec(text ?? '');
  return match ? { width: Number(match[1]), height: match[2] ? Number(match[2]) : null } : null;
}

/**
 * 筆記的一部分（嵌入 `#標題` 或 `#^區塊` 時）：
 * - 標題：從那個標題到下一個同層或更高層的標題之前
 * - 區塊：有 `^id` 的那一段（到空行為止）
 * 找不到時回傳 null。
 */
export function sectionOf(text: string, target: { heading: string | null; block: string | null }): string | null {
  const lines = text.split(/\r\n?|\n/);
  if (target.block) {
    const pattern = new RegExp(`\\s\\^${target.block.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
    const at = lines.findIndex((line) => pattern.test(line));
    if (at < 0) return null;
    let start = at;
    while (start > 0 && (lines[start - 1] ?? '').trim() !== '') start--;
    return lines.slice(start, at + 1).join('\n').replace(pattern, '');
  }
  if (target.heading) {
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
    const at = lines.findIndex((line) => {
      const match = heading.exec(line);
      return !!match && nameKey(match[2] ?? '') === nameKey(target.heading ?? '');
    });
    if (at < 0) return null;
    const level = heading.exec(lines[at] ?? '')?.[1]?.length ?? 1;
    let end = at + 1;
    while (end < lines.length) {
      const match = heading.exec(lines[end] ?? '');
      if (match && (match[1]?.length ?? 7) <= level) break;
      end++;
    }
    return lines.slice(at, end).join('\n');
  }
  return text;
}

class ImageWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly url: string | null,
    readonly file: EmbedFile | null,
    readonly size: { width: number; height: number | null } | null,
    readonly alt: string,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return other.key === this.key;
  }

  override get estimatedHeight(): number {
    return this.size?.height ?? 200;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span');
    box.className = 'cm-embed-image';
    const img = document.createElement('img');
    img.alt = this.alt;
    // 不用 loading="lazy"：編輯器本來就只畫出畫面上看得到的行，背景分頁裡 lazy 反而會延遲載入
    if (this.size) {
      img.style.width = `${this.size.width}px`;
      if (this.size.height) img.style.height = `${this.size.height}px`;
    }
    // 圖片載入後高度改變：請編輯器重新量測，游標與捲動位置才不會跑掉
    img.addEventListener('load', () => view.requestMeasure());
    const fail = (message: string) => {
      box.textContent = message;
      box.className = 'cm-embed-missing';
      view.requestMeasure();
    };
    img.addEventListener('error', () => fail(t('無法顯示圖片「{0}」', this.alt)));
    box.append(img);
    if (this.url) img.src = this.url;
    else if (this.file) {
      const source = view.state.facet(embedSource);
      source
        ?.image(this.file)
        .then((url) => (img.src = url))
        .catch(() => fail(t('無法載入圖片「{0}」', this.file?.name ?? '')));
    }
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class FileWidget extends WidgetType {
  constructor(
    readonly file: EmbedFile,
    readonly target: NoteTarget,
  ) {
    super();
  }

  override eq(other: FileWidget): boolean {
    return other.file.id === this.file.id;
  }

  toDOM(view: EditorView): HTMLElement {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'cm-embed-file';
    chip.textContent = this.file.name;
    chip.title = t('在新分頁用 Google Drive 開啟');
    chip.addEventListener('mousedown', (event) => event.preventDefault());
    chip.addEventListener('click', () => view.state.facet(embedSource)?.open(this.file, this.target, true));
    return chip;
  }
}

/**
 * PDF、音訊、影片（規格書 F-ATT-5）：用 Google Drive 自己的預覽框顯示與播放，不用把整個檔案下載到瀏覽器
 * （大的影片也不會拖慢編輯器）。預覽框是 Drive 的頁面，看不到 MD-Editor 的資料。
 */
class DrivePreviewWidget extends WidgetType {
  constructor(readonly file: EmbedFile) {
    super();
  }

  override eq(other: DrivePreviewWidget): boolean {
    return other.file.id === this.file.id;
  }

  override get estimatedHeight(): number {
    return this.file.kind === 'pdf' ? 480 : this.file.kind === 'video' ? 360 : 96;
  }

  toDOM(): HTMLElement {
    const box = document.createElement('div');
    box.className = `cm-embed-preview cm-embed-preview-${this.file.kind}`;
    const frame = document.createElement('iframe');
    frame.src = `https://drive.google.com/file/d/${encodeURIComponent(this.file.id)}/preview`;
    frame.title = this.file.name;
    frame.loading = 'lazy';
    frame.allow = 'autoplay; fullscreen';
    frame.referrerPolicy = 'no-referrer';
    box.append(frame);
    return box;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class NoteWidget extends WidgetType {
  private inner: EditorView | null = null;

  constructor(
    readonly file: EmbedFile,
    readonly target: NoteTarget,
    readonly depth: number,
    readonly chain: readonly string[],
  ) {
    super();
  }

  override eq(other: NoteWidget): boolean {
    return other.file.id === this.file.id && other.target.heading === this.target.heading && other.target.block === this.target.block;
  }

  override get estimatedHeight(): number {
    return 120;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-embed-note';
    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'cm-embed-note-title';
    const sub = this.target.heading ? ` › ${this.target.heading}` : this.target.block ? ` › ^${this.target.block}` : '';
    header.textContent = `${stripMd(this.file.name)}${sub}`;
    header.title = t('開啟原筆記（Ctrl＋點擊在新分頁開啟）');
    const source = view.state.facet(embedSource);
    header.addEventListener('mousedown', (event) => event.preventDefault());
    header.addEventListener('click', (event) => source?.open(this.file, this.target, event.ctrlKey || event.metaKey));
    const body = document.createElement('div');
    body.className = 'cm-embed-note-body';
    box.append(header, body);

    const say = (text: string) => {
      body.textContent = text;
      body.classList.add('cm-embed-note-message');
      view.requestMeasure();
    };
    if (this.chain.includes(this.file.id)) {
      say(t('（循環嵌入：這篇筆記已經在上層嵌入過，不再展開）'));
      return box;
    }
    if (this.depth >= MAX_DEPTH) {
      say(t('（嵌入超過 3 層，不再展開；點上方的名稱開啟）'));
      return box;
    }
    say(t('載入中…'));
    source
      ?.note(this.file)
      .then((text) => {
        const section = sectionOf(text, this.target);
        if (section === null) {
          say(t('找不到「{0}」', this.target.heading ?? `^${this.target.block}`));
          return;
        }
        body.textContent = '';
        body.classList.remove('cm-embed-note-message');
        this.inner = new EditorView({
          parent: body,
          state: EditorState.create({
            doc: section,
            extensions: [
              EditorState.readOnly.of(true),
              EditorView.editable.of(false),
              ignoreSelection.of(true),
              obsidianMarkdown(),
              livePreview,
              livePreviewTheme,
              embedPreview,
              embedTheme,
              EditorView.lineWrapping,
              linkStatus.of(view.state.facet(linkStatus)),
              ...(source ? [embedSource.of(source)] : []),
              embedContext.of({ depth: this.depth + 1, chain: [...this.chain, this.file.id] }),
            ],
          }),
        });
        view.requestMeasure();
      })
      .catch(() => say(t('無法載入「{0}」', this.file.name)));
    return box;
  }

  override destroy(): void {
    this.inner?.destroy();
    this.inner = null;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** 畫面上看得到的嵌入換成圖片、筆記或檔案；游標所在的行顯示原文 */
function computeEmbeds(view: EditorView): DecorationSet {
  const { state } = view;
  const source = state.facet(embedSource);
  const context = state.facet(embedContext);
  const activeLines = new Set<number>();
  for (const range of state.selection.ranges) {
    for (let n = state.doc.lineAt(range.from).number; n <= state.doc.lineAt(range.to).number; n++) activeLines.add(n);
  }
  // 唯讀的巢狀嵌入沒有游標，不用顯示原文
  const isActive = (pos: number) => !state.readOnly && activeLines.has(state.doc.lineAt(pos).number);
  const decorations: Range<Decoration>[] = [];
  const add = (from: number, to: number, widget: WidgetType) => decorations.push(Decoration.replace({ widget }).range(from, to));

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name === 'Embed') {
          if (isActive(node.from)) return false;
          const parts = parseWikiLink(state.sliceDoc(node.from + 3, node.to - 2));
          const file = source?.resolve(parts, false) ?? null;
          if (!file) return false;
          if (file.kind === 'image') {
            add(node.from, node.to, new ImageWidget(`${file.id}|${parts.alias ?? ''}`, null, file, parseSize(parts.alias), file.name));
          } else if (file.kind === 'note') {
            add(node.from, node.to, new NoteWidget(file, parts, context.depth, context.chain));
          } else if (file.kind === 'pdf' || file.kind === 'audio' || file.kind === 'video') {
            add(node.from, node.to, new DrivePreviewWidget(file));
          } else {
            add(node.from, node.to, new FileWidget(file, parts));
          }
          return false;
        }
        if (node.name === 'Image') {
          if (isActive(node.from)) return false;
          const url = node.node.getChild('URL');
          if (!url) return false;
          const href = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
          const altText = state.sliceDoc(node.from + 2, state.sliceDoc(node.from, node.to).indexOf('](') + node.from);
          const pipe = altText.lastIndexOf('|');
          const size = pipe >= 0 ? parseSize(altText.slice(pipe + 1)) : null;
          const alt = size && pipe >= 0 ? altText.slice(0, pipe) : altText;
          if (isExternalUrl(href)) {
            // 只顯示 https 的外部圖片（CSP 也只允許 https）
            if (/^https:\/\//i.test(href)) add(node.from, node.to, new ImageWidget(`url|${href}|${altText}`, href, null, size, alt));
            return false;
          }
          const target = parseMarkdownPath(href);
          const file = source?.resolve(target, true) ?? null;
          if (file?.kind === 'image') add(node.from, node.to, new ImageWidget(`${file.id}|${altText}`, null, file, size, alt || file.name));
          return false;
        }
        return undefined;
      },
    });
  }
  return Decoration.set(decorations, true);
}

export const embedPreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(readonly view: EditorView) {
      this.decorations = computeEmbeds(view);
    }

    update(update: ViewUpdate) {
      if (update.view.composing || update.view.compositionStarted) {
        // 選字中不重算（R7），只位移
        this.decorations = this.decorations.map(update.changes);
        return;
      }
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.facet(embedSource) !== update.state.facet(embedSource)
      ) {
        this.decorations = computeEmbeds(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** 現在是否按住 Ctrl（Mac 是 Cmd）：連結預覽浮窗只在按住時出現（F-LINK-10，比照 Obsidian） */
let modifierHeld = false;
if (typeof window !== 'undefined') {
  const track = (event: KeyboardEvent | MouseEvent) => (modifierHeld = event.ctrlKey || event.metaKey);
  window.addEventListener('keydown', track, true);
  window.addEventListener('keyup', track, true);
  window.addEventListener('mousemove', track, true);
  window.addEventListener('blur', () => (modifierHeld = false));
}

/**
 * 連結預覽浮窗（規格書 F-LINK-10）：按住 Ctrl、滑鼠停在 `[[連結]]` 或 Markdown 連結上，顯示目標筆記（或指定的標題、區塊）的唯讀預覽。
 * 用和嵌入筆記同一個內嵌框（最多 3 層、防止循環）。只讀取，不改寫任何內容。
 */
export const linkPreview = hoverTooltip(
  (view, pos) => {
    if (!modifierHeld) return null;
    const source = view.state.facet(embedSource);
    const link = linkAt(view.state, pos);
    if (!source || link?.kind !== 'note' || link.embed || link.target.path === '') return null;
    const file = source.resolve(link.target, link.markdown);
    if (!file || file.kind !== 'note') return null;
    const context = view.state.facet(embedContext);
    return {
      pos,
      above: false,
      create: (tooltipView) => {
        const widget = new NoteWidget(file, link.target, context.depth, context.chain);
        const dom = document.createElement('div');
        dom.className = 'cm-link-preview';
        dom.append(widget.toDOM(tooltipView));
        return { dom, destroy: () => widget.destroy() };
      },
    };
  },
  { hoverTime: 300 },
);

export const embedTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-hover:has(.cm-link-preview)': {
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '6px',
    backgroundColor: 'var(--background-primary)',
    boxShadow: 'var(--shadow-overlay)',
  },
  '.cm-link-preview': {
    width: 'min(28rem, 80vw)',
    maxHeight: '20rem',
    overflow: 'auto',
    padding: '8px 12px',
    fontSize: '0.875rem',
  },
  '.cm-link-preview .cm-embed-note': { margin: '0', borderLeft: '0', padding: '0' },
  '.cm-embed-image': { display: 'inline-block', maxWidth: '100%', verticalAlign: 'bottom' },
  '.cm-embed-image img': { display: 'block', maxWidth: '100%', height: 'auto', borderRadius: '4px' },
  '.cm-embed-missing, .cm-embed-note-message': { color: 'var(--text-muted)', fontSize: '0.875rem' },
  // 嵌入的預覽框與筆記放在行內：上下 margin 會穿出這一行（margin collapse），CodeMirror 量不到，
  // 點擊位置會偏掉，所以不設上下 margin
  '.cm-embed-preview': {
    display: 'block',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '6px',
    overflow: 'hidden',
    backgroundColor: 'var(--background-secondary)',
  },
  '.cm-embed-preview iframe': { display: 'block', width: '100%', border: '0' },
  '.cm-embed-preview-pdf iframe': { height: '480px' },
  '.cm-embed-preview-video iframe': { height: '360px' },
  '.cm-embed-preview-audio iframe': { height: '96px' },
  '.cm-embed-file': {
    padding: '1px 8px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '4px',
    backgroundColor: 'var(--background-secondary)',
    color: 'var(--text-accent)',
    font: 'inherit',
    fontSize: '0.875rem',
    cursor: 'pointer',
  },
  '.cm-embed-note': {
    display: 'block',
    padding: '4px 0 6px 12px',
    borderLeft: '1px solid var(--interactive-accent)',
  },
  '.cm-embed-note-title': {
    display: 'block',
    padding: '0',
    border: '0',
    background: 'transparent',
    color: 'var(--text-muted)',
    font: 'inherit',
    fontSize: '0.8125rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  '.cm-embed-note-title:hover': { color: 'var(--text-accent)' },
  '.cm-embed-note-body .cm-content': { padding: '2px 0', maxWidth: 'none' },
  '.cm-embed-note-body .cm-line': { padding: '0' },
  '.cm-embed-note-body .cm-editor': { backgroundColor: 'transparent' },
});
