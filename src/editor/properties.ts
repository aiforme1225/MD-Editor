/**
 * YAML 屬性（frontmatter）的唯讀面板（規格書 F-SYN-4、鐵則 S-7）：
 * - 即時預覽模式：筆記開頭的 frontmatter 換成「屬性」面板，只能看；按「在原始碼中編輯」切到原始碼模式直接改文字
 * - 原始碼模式：照原文顯示，可以編輯（YAML 只會因為使用者直接編輯文字而改變）
 * - 只看得懂簡單的寫法（`鍵: 值`、`鍵: [甲, 乙]`、`鍵:` 下面接 `- 項目`）；看不懂（巢狀、多行字串等）時面板直接顯示原文
 * 不使用 YAML 函式庫，也從不重新產生 YAML（S-7）。
 *
 * 即時預覽時 frontmatter 這一段不能直接打字：游標不會停在裡面，打字也不會改到它，避免不小心把屬性改壞。
 */
import { t } from '../i18n';
import { EditorState, type Extension, Facet, StateField, type Transaction } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { readFrontmatter } from '../index/parse';

export interface Property {
  key: string;
  /** 清單值有多個；空的值是空陣列 */
  values: string[];
  /** 是不是清單（`[甲, 乙]` 或 `- 項目`） */
  list: boolean;
}

export type Properties = { kind: 'parsed'; items: Property[] } | { kind: 'raw'; text: string };

const unquote = (value: string) => (/^(['"]).*\1$/.test(value) ? value.slice(1, -1) : value);
/** 去掉 YAML 行內註解（`#` 前面要有空白） */
const stripComment = (value: string) => {
  const index = value.search(/\s#/);
  return index < 0 ? value : value.slice(0, index);
};

/** 解析 frontmatter 的文字（不含上下的 ---）；看不懂的寫法回傳原文 */
export function parseProperties(raw: string): Properties {
  const items: Property[] = [];
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.trim() === '' || /^\s*#/.test(line)) continue;
    const match = /^([^\s:#][^:]*?)\s*:(?:\s+(.*)|\s*)$/.exec(line);
    if (!match) return { kind: 'raw', text: raw };
    const key = (match[1] ?? '').trim();
    const value = stripComment(match[2] ?? '').trim();
    if (value.startsWith('[')) {
      if (!value.endsWith(']')) return { kind: 'raw', text: raw };
      const inner = value.slice(1, -1).trim();
      items.push({ key, values: inner === '' ? [] : inner.split(',').map((item) => unquote(item.trim())), list: true });
      continue;
    }
    if (/^[|>{]/.test(value)) return { kind: 'raw', text: raw };
    if (value !== '') {
      items.push({ key, values: [unquote(value)], list: false });
      continue;
    }
    // 下面接 `- 項目` 的清單；縮排的其他內容（巢狀）看不懂
    const values: string[] = [];
    while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1] ?? '')) {
      const item = /^\s*-\s*(.*)$/.exec(lines[i + 1] ?? '');
      if (!item) return { kind: 'raw', text: raw };
      values.push(unquote(stripComment(item[1] ?? '').trim()));
      i++;
    }
    items.push({ key, values, list: values.length > 0 });
  }
  return { kind: 'parsed', items };
}

/** 文件開頭的 frontmatter：原文範圍（含上下的 ---）與解析結果；沒有時回傳 null */
export function frontmatterOf(text: string): { to: number; raw: string; properties: Properties } | null {
  const front = readFrontmatter(text);
  if (!front) return null;
  // readFrontmatter 回傳的 end 是內文的起點（在 --- 的換行之後）；範圍取到 --- 那一行的結尾
  const to = text[front.end - 1] === '\n' ? front.end - 1 : front.end;
  return { to, raw: front.raw, properties: parseProperties(front.raw) };
}

/** 「在原始碼中編輯」：由建立編輯器的地方提供（切換到原始碼模式） */
export const editSourceFacet = Facet.define<() => void, (() => void) | null>({
  combine: (values) => values[0] ?? null,
});

class PropertiesWidget extends WidgetType {
  constructor(
    readonly raw: string,
    readonly properties: Properties,
  ) {
    super();
  }

  override eq(other: PropertiesWidget): boolean {
    return other.raw === this.raw;
  }

  toDOM(view: EditorView): HTMLElement {
    // 外層只負責和下方內容的間距（用 padding）：區塊 widget 的 margin 量不到高度，
    // CodeMirror 換算點擊位置時會偏掉（點第一行跑到第二行）
    const wrap = document.createElement('div');
    wrap.className = 'cm-properties-wrap';
    const box = document.createElement('div');
    box.className = 'cm-properties';
    wrap.append(box);
    box.setAttribute('aria-label', t('屬性（唯讀）'));
    const header = document.createElement('div');
    header.className = 'cm-properties-header';
    const title = document.createElement('span');
    title.textContent = t('屬性');
    const hint = document.createElement('span');
    hint.className = 'cm-properties-hint';
    hint.textContent = t('唯讀');
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'cm-properties-edit';
    edit.textContent = t('在原始碼中編輯');
    edit.title = t('切換到原始碼模式，直接修改 YAML 文字（Ctrl+E）');
    edit.addEventListener('mousedown', (event) => event.preventDefault());
    edit.addEventListener('click', () => view.state.facet(editSourceFacet)?.());
    header.append(title, hint, edit);
    box.append(header);

    if (this.properties.kind === 'raw') {
      const pre = document.createElement('pre');
      pre.className = 'cm-properties-raw';
      pre.textContent = this.properties.text;
      box.append(pre);
      return wrap;
    }
    const list = document.createElement('dl');
    list.className = 'cm-properties-list';
    for (const item of this.properties.items) {
      const key = document.createElement('dt');
      key.textContent = item.key;
      const value = document.createElement('dd');
      if (item.values.length === 0) {
        value.className = 'cm-properties-empty';
        value.textContent = t('（空白）');
      } else if (item.list || /^(tags?|aliases?|cssclass(es)?)$/i.test(item.key)) {
        for (const text of item.values) {
          const chip = document.createElement('span');
          chip.className = /^tags?$/i.test(item.key) ? 'cm-properties-chip cm-properties-tag' : 'cm-properties-chip';
          chip.textContent = /^tags?$/i.test(item.key) ? text.replace(/^#?/, '#') : text;
          value.append(chip);
        }
      } else {
        value.textContent = item.values[0] ?? '';
      }
      list.append(key, value);
    }
    box.append(list);
    return wrap;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function build(state: EditorState): { set: DecorationSet; to: number } {
  const front = frontmatterOf(state.doc.toString());
  if (!front) return { set: Decoration.none, to: -1 };
  const widget = new PropertiesWidget(front.raw, front.properties);
  return { set: Decoration.set([Decoration.replace({ widget, block: true }).range(0, front.to)]), to: front.to };
}

const propertiesField = StateField.define<{ set: DecorationSet; to: number }>({
  create: build,
  update: (value, tr) => (tr.docChanged ? build(tr.state) : value),
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.set),
    EditorView.atomicRanges.of((view) => view.state.field(field).set),
  ],
});

/**
 * 即時預覽時保護 frontmatter：使用者的輸入或刪除如果會改到 frontmatter 那一段（含結尾的 --- 與後面的換行），
 * 就不套用，請到原始碼模式修改。唯一允許的是在 frontmatter 結尾後面「換行」開始寫內文。
 * 不是使用者輸入的變更（例如載入其他裝置的新版本、復原）不攔。
 */
const protectFrontmatter = EditorState.transactionFilter.of((tr: Transaction) => {
  const front = tr.startState.field(propertiesField, false);
  if (!front || front.to < 0 || !tr.docChanged) return tr;
  if (!tr.isUserEvent('input') && !tr.isUserEvent('delete') && !tr.isUserEvent('move')) return tr;
  let touches = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (fromA < front.to) touches = true;
    else if (fromA === front.to && (toA > fromA || !inserted.toString().startsWith('\n'))) touches = true;
  });
  return touches ? [] : tr;
});

/** 即時預覽模式用：屬性面板＋保護 frontmatter */
export const propertiesPreview: Extension = [propertiesField, protectFrontmatter];

/** 面板的樣式（顏色都用 theme.css 的變數） */
export const propertiesTheme = EditorView.theme({
  // 間距放在外層的 padding（見 toDOM 的說明），框本身不設 margin
  '.cm-properties-wrap': { paddingBottom: '1.2em' },
  '.cm-properties': {
    padding: '8px 12px 10px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '6px',
    backgroundColor: 'var(--background-secondary)',
    fontFamily: 'var(--font-interface)',
    fontSize: '0.875rem',
    lineHeight: '1.5',
  },
  '.cm-properties-header': { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', color: 'var(--text-muted)', fontWeight: '600', fontSize: '0.8125rem' },
  '.cm-properties-hint': { fontWeight: '400' },
  '.cm-properties-edit': {
    marginLeft: 'auto',
    padding: '2px 8px',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '4px',
    backgroundColor: 'var(--background-primary)',
    color: 'var(--text-normal)',
    font: 'inherit',
    fontWeight: '400',
    fontSize: '0.8125rem',
    cursor: 'pointer',
  },
  '.cm-properties-edit:hover': { borderColor: 'var(--text-faint)' },
  '.cm-properties-list': { display: 'grid', gridTemplateColumns: 'minmax(5rem, max-content) 1fr', gap: '4px 16px', margin: '0' },
  '.cm-properties-list dt': { color: 'var(--text-muted)', overflowWrap: 'anywhere' },
  '.cm-properties-list dd': { margin: '0', display: 'flex', flexWrap: 'wrap', gap: '4px', overflowWrap: 'anywhere' },
  '.cm-properties-empty': { color: 'var(--text-muted)' },
  '.cm-properties-chip': { padding: '0 0.45em', borderRadius: '1em', backgroundColor: 'var(--background-modifier-hover)' },
  '.cm-properties-tag': { backgroundColor: 'var(--tag-background)', color: 'var(--text-accent)' },
  '.cm-properties-raw': { margin: '0', fontFamily: 'var(--font-monospace)', fontSize: '0.8125rem', whiteSpace: 'pre-wrap' },
});
