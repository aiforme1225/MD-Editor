/**
 * 衝突對話框「手動合併」的合併結果：可以直接修改的小型 CodeMirror 編輯器，並依來源替每一行上底色
 * （來自「我的」用米色、來自「Drive 上的」用淺藍，和上方的比對一致；兩邊相同的行不上色）。
 *
 * - 底色是「行裝飾」，使用者手動修改時會跟著原本那幾行移動；自己新打的行不上色
 * - 改選上方的選項時由對話框呼叫 setContent 整份換掉，底色重新計算
 * - 只在對話框裡用，不碰 Drive；存檔仍由對話框交給編輯器主畫面
 */
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import {
  Annotation,
  EditorState,
  type Range,
  RangeSet,
  RangeValue,
  StateEffect,
  StateField,
  type Transaction,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap } from '@codemirror/view';
import type { LineOrigin } from '../sync/diff';

/** 程式整份換掉內容（不是使用者打字）：不算「手動改過」 */
const programmatic = Annotation.define<boolean>();

/** 換上新的來源標示 */
const setOrigins = StateEffect.define<readonly LineOrigin[]>();

const LINE_CLASS: Partial<Record<LineOrigin, Decoration>> = {
  mine: Decoration.line({ class: 'cm-merge-mine' }),
  theirs: Decoration.line({ class: 'cm-merge-theirs' }),
};

/**
 * 記住「這一行來自哪個版本」的標記，放在每一行的開頭。
 * startSide 為正：在行首插入文字（例如在上面多打一行）時，標記留在原本那行的文字前面，不會被新打的行搶走。
 * 整行被刪掉時由 dropDeletedLines 先把標記拿掉，不會跑到隔壁行去。
 */
class OriginMarker extends RangeValue {
  constructor(readonly origin: 'mine' | 'theirs') {
    super();
  }
  // 是單一位置的標記：startSide 和 endSide 要一樣，否則 map 時會被當成範圍而丟掉
  override startSide = 1;
  override endSide = 1;
  override point = true;
  override eq(other: RangeValue) {
    return other instanceof OriginMarker && other.origin === this.origin;
  }
}

const MARKERS = { mine: new OriginMarker('mine'), theirs: new OriginMarker('theirs') };

/** 依每一行的來源放上標記（兩邊相同的行不放） */
function markersFor(state: EditorState, origins: readonly LineOrigin[]): RangeSet<OriginMarker> {
  const ranges: Range<OriginMarker>[] = [];
  const count = Math.min(origins.length, state.doc.lines);
  for (let i = 0; i < count; i++) {
    const origin = origins[i];
    if (origin === 'mine' || origin === 'theirs') ranges.push(MARKERS[origin].range(state.doc.line(i + 1).from));
  }
  return RangeSet.of(ranges);
}

/** 標記所在的行 → 行底色 */
function decorate(state: EditorState, markers: RangeSet<OriginMarker>): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  let lastLine = -1;
  for (let cursor = markers.iter(); cursor.value; cursor.next()) {
    const line = state.doc.lineAt(cursor.from);
    if (line.number === lastLine) continue;
    lastLine = line.number;
    const deco = LINE_CLASS[cursor.value.origin];
    if (deco) ranges.push(deco.range(line.from));
  }
  return Decoration.set(ranges);
}

/**
 * 拿掉「整行被刪掉」的那幾行的標記：那一行的文字全部刪掉，而且前面或後面的換行也一起刪掉（行消失了）。
 * 只刪掉一部分文字、或刪光文字但留下空行時，標記照樣保留。
 */
function dropDeletedLines(markers: RangeSet<OriginMarker>, tr: Transaction): RangeSet<OriginMarker> {
  const doc = tr.startState.doc;
  const deleted: [number, number][] = [];
  tr.changes.iterChangedRanges((fromA, toA) => {
    if (toA > fromA) deleted.push([fromA, toA]);
  });
  if (deleted.length === 0) return markers;
  return markers.update({
    filter: (from) => {
      const line = doc.lineAt(from);
      return !deleted.some(([a, b]) => a <= line.from && b >= line.to && (a < line.from || b > line.to));
    },
  });
}

/** 每一行的來源標記：使用者修改時跟著文字移動（map），換內容時重新放 */
const originField = StateField.define<RangeSet<OriginMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setOrigins)) return markersFor(tr.state, effect.value);
    return tr.docChanged ? dropDeletedLines(value, tr).map(tr.changes) : value;
  },
  provide: (field) => EditorView.decorations.compute([field, 'doc'], (state) => decorate(state, state.field(field))),
});

/** 外觀：沿用原本文字框的樣子（等寬字、邊框、可捲動）；左側色條讓色弱或深色模式下也分得出來 */
const theme = EditorView.theme({
  '&': {
    height: '16rem',
    border: '1px solid var(--background-modifier-border)',
    borderRadius: '4px',
    background: 'var(--background-primary)',
    color: 'var(--text-normal)',
    fontSize: '0.8125rem',
    fontWeight: '400',
  },
  '&.cm-focused': { outline: '2px solid var(--interactive-accent)', outlineOffset: '-1px' },
  '.cm-scroller': { fontFamily: 'var(--font-monospace)', lineHeight: '1.6' },
  '.cm-content': { padding: '6px 0', caretColor: 'var(--text-normal)' },
  '.cm-line': { padding: '0 10px', borderLeft: '3px solid transparent' },
  '.cm-merge-mine': { background: 'var(--diff-mine-bg)', borderLeftColor: 'var(--diff-mine-bar)' },
  '.cm-merge-theirs': { background: 'var(--diff-theirs-bg)', borderLeftColor: 'var(--diff-theirs-bar)' },
});

export interface MergeView {
  /** 整份換掉內容與來源標示（改選上方的選項時） */
  setContent(text: string, origins: readonly LineOrigin[]): void;
  /** 目前的內容 */
  text(): string;
  /** 捲到第幾行（從 0 起算），讓那一處不同出現在畫面上方 */
  scrollToLine(line: number): void;
  destroy(): void;
}

export function createMergeView(
  parent: HTMLElement,
  options: { text: string; origins: readonly LineOrigin[]; label: string; onUserEdit: (text: string) => void },
): MergeView {
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.text,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        originField,
        theme,
        // 螢幕閱讀器唸得出這是什麼；底色只是輔助，來源在上方的比對都有文字標示
        EditorView.contentAttributes.of({ 'aria-label': options.label, spellcheck: 'false' }),
        EditorView.updateListener.of((update) => {
          const byProgram = update.transactions.some((tr) => tr.annotation(programmatic));
          if (update.docChanged && !byProgram) options.onUserEdit(update.state.doc.toString());
        }),
      ],
    }),
  });
  view.dispatch({ effects: setOrigins.of(options.origins), annotations: programmatic.of(true) });

  return {
    setContent(text, origins) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        effects: setOrigins.of(origins),
        annotations: programmatic.of(true),
      });
    },
    text: () => view.state.doc.toString(),
    scrollToLine(line) {
      const doc = view.state.doc;
      const target = doc.line(Math.min(Math.max(line + 1, 1), doc.lines));
      view.dispatch({ effects: EditorView.scrollIntoView(target.from, { y: 'start', yMargin: 8 }) });
    },
    destroy: () => view.destroy(),
  };
}
