/**
 * `[[` 自動完成（規格書 F-LINK-4、F-LINK-6）：輸入 `[[` 後列出 vault 中的檔案，依檔名與路徑模糊搜尋（含中文），
 * 顯示路徑以區分同名檔案；插入的連結格式依 Obsidian 的 newLinkFormat 與 useMarkdownLinks 設定。
 * frontmatter 有 aliases 的筆記也可以用別名找到，選了別名會插入 `[[筆記|別名]]`（vault 索引解析出的別名）。
 * 中文輸入法選字中不跳出清單，選字結束後才更新（F-ED-6）。
 */
import { t } from '../i18n';
import { autocompletion, type Completion, type CompletionContext, type CompletionResult, startCompletion } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { isMarkdownName, nameKey } from '../vault/filename';
import { folderOf, type LinkSettings, linkText, stripMd, type VaultFile } from '../vault/resolve';

export interface LinkContext {
  files: readonly VaultFile[];
  /** 目前筆記在 vault 中的路徑 */
  fromPath: string;
  settings: LinkSettings;
  /** 筆記的別名（vault 索引建立好之後才有） */
  aliases?: readonly { file: VaultFile; alias: string }[];
}

/** 選了別名時插入的連結：雙向連結加上 `|別名`，Markdown 連結把顯示文字換成別名 */
export function aliasLinkText(link: string, alias: string): string {
  if (link.startsWith('[[')) return `${link.slice(0, -2)}|${alias}]]`;
  return link.replace(/^\[[^\]]*\]/, `[${alias.replace(/[[\]]/g, '')}]`);
}

/** 依查詢字串排序的別名（只有輸入了文字才列出，避免清單一開始就被別名塞滿） */
export function rankAliases(aliases: readonly { file: VaultFile; alias: string }[], query: string) {
  if (query.trim() === '') return [];
  return aliases
    .map((item) => ({ item, score: fuzzyScore(query, item.alias) }))
    .filter((entry): entry is { item: { file: VaultFile; alias: string }; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((entry) => ({ ...entry.item, score: entry.score }));
}

const MAX_OPTIONS = 50;
const TRIGGER = /\[\[[^[\]|#\n]*$/;

/**
 * 模糊比對分數：字元依序出現即可（中文逐字比對），開頭符合、連續符合、檔名符合的分數較高；不符合時回傳 null
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = nameKey(query).replace(/\s+/g, '');
  const t = nameKey(text);
  if (q === '') return 0;
  if (t.startsWith(q)) return 1000 - t.length;
  const index = t.indexOf(q);
  if (index >= 0) return 800 - index - t.length;
  let score = 0;
  let last = -1;
  for (const char of q) {
    const found = t.indexOf(char, last + 1);
    if (found < 0) return null;
    score += found === last + 1 ? 10 : 1;
    last = found;
  }
  return score - t.length / 100;
}

/** 依查詢字串排序的檔案（筆記排在附件前面） */
export function rankFiles(files: readonly VaultFile[], query: string): VaultFile[] {
  const scored: { file: VaultFile; score: number }[] = [];
  for (const file of files) {
    const byName = fuzzyScore(query, stripMd(file.name));
    const byPath = fuzzyScore(query, stripMd(file.path));
    const score = Math.max(byName === null ? -Infinity : byName + 50, byPath ?? -Infinity);
    if (score === -Infinity) continue;
    scored.push({ file, score: score + (isMarkdownName(file.name) ? 100 : 0) });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path))
    .slice(0, MAX_OPTIONS)
    .map((item) => item.file);
}

export function wikiLinkCompletion(getContext: () => LinkContext | null) {
  const source = (context: CompletionContext): CompletionResult | null => {
    if (context.view?.composing) return null;
    const match = context.matchBefore(TRIGGER);
    const links = getContext();
    if (!match || !links) return null;
    const query = match.text.slice(2);
    const insertLink = (view: EditorView, to: number, insert: string) => {
      // 連同 `[[` 與自動配對的 `]]` 一起換成完整的連結
      const end = view.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to;
      view.dispatch({
        changes: { from: match.from, to: end, insert },
        selection: { anchor: match.from + insert.length },
        userEvent: 'input.complete',
      });
    };
    const aliasOptions: Completion[] = rankAliases(links.aliases ?? [], query).map(({ file, alias }) => ({
      label: alias,
      detail: t('別名 → {0}', stripMd(file.name)),
      type: 'text',
      apply: (view, _completion, _from, to) =>
        insertLink(view, to, aliasLinkText(linkText(links.files, file, links.fromPath, links.settings), alias)),
    }));
    const fileOptions: Completion[] = rankFiles(links.files, query).map((file) => ({
      label: stripMd(file.name),
      detail: folderOf(file.path) || undefined,
      type: isMarkdownName(file.name) ? 'text' : 'variable',
      apply: (view, _completion, _from, to) => insertLink(view, to, linkText(links.files, file, links.fromPath, links.settings)),
    }));
    // 檔名完全符合的排最前面；別名排在其他檔案之前（使用者特地打了別名）
    const options = query.trim() !== '' && fileOptions[0] && nameKey(fileOptions[0].label) === nameKey(query)
      ? [fileOptions[0], ...aliasOptions, ...fileOptions.slice(1)]
      : [...aliasOptions, ...fileOptions];
    return { from: match.from + 2, options, filter: false };
  };

  return [
    autocompletion({ override: [source], icons: false, activateOnTyping: true }),
    // 選字結束：如果在 `[[` 之後，重新列出清單
    EditorView.domEventHandlers({
      compositionend: (_event, view) => {
        setTimeout(() => {
          const pos = view.state.selection.main.head;
          const line = view.state.doc.lineAt(pos);
          if (TRIGGER.test(line.text.slice(0, pos - line.from))) startCompletion(view);
        });
      },
    }),
  ];
}
