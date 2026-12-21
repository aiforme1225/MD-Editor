/**
 * Callout 折疊（規格書 F-SYN-5）：`> [!note]-` 預設收合、`> [!note]+` 預設展開，標題行右邊有收合／展開按鈕。
 * 收合時只顯示標題行，內容隱藏（游標移進內容時自動展開，才能編輯）。
 * 展開或收合只是畫面上的狀態，不會改寫 `+`、`-`（不修改原文，鐵則 S-6）。
 */
import { t } from '../i18n';
import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Range, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';

const CALLOUT = /^\s*>\s*\[![^\]\s]+\]([+-])/;

/** 使用者切換過的 Callout（記第一行的開頭位置；文件修改時跟著位移）：值是「現在是否收合」 */
const toggleFold = StateEffect.define<{ pos: number; folded: boolean }>({
  map: (value, change) => ({ ...value, pos: change.mapPos(value.pos) }),
});

const overrides = StateField.define<Map<number, boolean>>({
  create: () => new Map(),
  update(value, tr) {
    let next = value;
    if (tr.docChanged) {
      next = new Map();
      for (const [pos, folded] of value) next.set(tr.changes.mapPos(pos), folded);
    }
    for (const effect of tr.effects) {
      if (effect.is(toggleFold)) {
        if (next === value) next = new Map(value);
        next.set(effect.value.pos, effect.value.folded);
      }
    }
    return next;
  },
});

class FoldButton extends WidgetType {
  constructor(
    readonly pos: number,
    readonly folded: boolean,
  ) {
    super();
  }

  override eq(other: FoldButton): boolean {
    return other.pos === this.pos && other.folded === this.folded;
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-callout-fold';
    button.textContent = this.folded ? t('展開') : t('收合');
    button.setAttribute('aria-expanded', String(!this.folded));
    button.title = this.folded ? t('展開這個 Callout') : t('收合這個 Callout');
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => view.dispatch({ effects: toggleFold.of({ pos: this.pos, folded: !this.folded }) }));
    return button;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function compute(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const chosen = state.field(overrides);
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'Blockquote') return node.name === 'Document' ? undefined : false;
      const first = state.doc.lineAt(node.from);
      const match = CALLOUT.exec(first.text);
      if (!match) return false;
      const last = state.doc.lineAt(node.to);
      if (last.number === first.number) return false;
      const folded = chosen.get(first.from) ?? match[1] === '-';
      // 游標在內容裡：自動展開，才能編輯
      const inside = state.selection.ranges.some((range) => range.to > first.to && range.from <= last.to);
      decorations.push(Decoration.widget({ widget: new FoldButton(first.from, folded && !inside), side: 1 }).range(first.to));
      if (folded && !inside) decorations.push(Decoration.replace({ block: true }).range(first.to + 1, last.to));
      return false;
    },
  });
  return Decoration.set(decorations, true);
}

const foldDecorations = StateField.define<DecorationSet>({
  create: compute,
  update: (value, tr) =>
    tr.docChanged || tr.selection || tr.effects.some((effect) => effect.is(toggleFold)) || syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ? compute(tr.state)
      : value,
  provide: (field) => EditorView.decorations.from(field),
});

export const calloutFold = [overrides, foldDecorations];

export const calloutFoldTheme = EditorView.theme({
  '.cm-callout-fold': {
    marginLeft: '8px',
    padding: '0 6px',
    border: '0',
    borderRadius: '3px',
    background: 'transparent',
    color: 'var(--text-muted)',
    font: 'inherit',
    fontSize: '0.75rem',
    cursor: 'pointer',
  },
  '.cm-callout-fold:hover': { backgroundColor: 'var(--background-modifier-hover)', color: 'var(--text-normal)' },
});
