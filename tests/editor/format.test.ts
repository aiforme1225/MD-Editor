import { markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  type FormatCommand,
  insertCallout,
  insertCodeBlock,
  insertHorizontalRule,
  insertLink,
  insertTable,
  insertWikilink,
  toggleBold,
  toggleBulletList,
  toggleHeading,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleOrderedList,
  toggleQuote,
  toggleStrikethrough,
  toggleTaskList,
} from '../../src/editor/format';

/** 用「|」標記游標、用「«」「»」標記選取範圍，例如 "a «粗體» b"、"a | b" */
function make(source: string): EditorState {
  const anchor = source.indexOf('«');
  if (anchor >= 0) {
    const head = source.indexOf('»') - 1;
    const doc = source.replace('«', '').replace('»', '');
    return EditorState.create({ doc, selection: EditorSelection.range(anchor, head) });
  }
  const cursor = source.indexOf('|');
  return EditorState.create({ doc: source.replace('|', ''), selection: EditorSelection.cursor(Math.max(cursor, 0)) });
}

/** 套用指令後的編輯器狀態 */
function apply(command: FormatCommand, source: string): EditorState | null {
  const state = make(source);
  const spec = command(state);
  return spec ? state.update(spec).state : null;
}

/** 套用指令後，用同樣的標記方式描述結果 */
function run(command: FormatCommand, source: string): string {
  const next = apply(command, source);
  if (!next) return 'null';
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return from === to ? `${doc.slice(0, from)}|${doc.slice(from)}` : `${doc.slice(0, from)}«${doc.slice(from, to)}»${doc.slice(to)}`;
}

describe('行內格式', () => {
  it('選取文字加上粗體，選取範圍保持在文字上', () => {
    expect(run(toggleBold, '前 «粗體» 後')).toBe('前 **«粗體»** 後');
  });

  it('再按一次取消粗體', () => {
    expect(run(toggleBold, '前 **«粗體»** 後')).toBe('前 «粗體» 後');
  });

  it('連符號一起選取時也能取消', () => {
    expect(run(toggleBold, '前 «**粗體**» 後')).toBe('前 «粗體» 後');
  });

  it('沒有選取：插入一對符號，游標放中間', () => {
    expect(run(toggleBold, '前 | 後')).toBe('前 **|** 後');
  });

  it('粗體裡的文字加斜體，不會誤刪粗體的星號', () => {
    expect(run(toggleItalic, '**«粗體»**')).toBe('***«粗體»***');
  });

  it('螢光', () => {
    expect(run(toggleHighlight, '«重點»')).toBe('==«重點»==');
  });
});

describe('標題', () => {
  it('內文變成二級標題', () => {
    expect(run(toggleHeading(2), '標|題')).toBe('## 標|題');
  });

  it('一級標題改成三級', () => {
    expect(run(toggleHeading(3), '# 標|題')).toBe('### 標|題');
  });

  it('同一層級再按一次取消', () => {
    expect(run(toggleHeading(2), '## 標|題')).toBe('標|題');
  });

  it('空行：游標放在「## 」後面，可以直接打字', () => {
    expect(run(toggleHeading(2), '|')).toBe('## |');
  });

  it('游標在行首：游標跟著移到「# 」後面', () => {
    expect(run(toggleHeading(1), '|標題')).toBe('# |標題');
  });
});

describe('清單、待辦、引用', () => {
  it('多行變成項目清單', () => {
    expect(run(toggleBulletList, '«一\n二»')).toBe('- «一\n- 二»');
  });

  it('全部都是項目清單時取消', () => {
    expect(run(toggleBulletList, '«- 一\n- 二»')).toBe('«一\n二»');
  });

  it('編號清單依序編號', () => {
    expect(run(toggleOrderedList, '«一\n二\n三»')).toBe('1. «一\n2. 二\n3. 三»');
  });

  it('項目清單改成編號清單，不會疊成「1. - 」', () => {
    expect(run(toggleOrderedList, '- 一|')).toBe('1. 一|');
  });

  it('待辦', () => {
    expect(run(toggleTaskList, '買牛奶|')).toBe('- [ ] 買牛奶|');
  });

  it('待辦（含已完成的）再按一次取消', () => {
    expect(run(toggleTaskList, '«- [x] 完成\n- [ ] 未完成»')).toBe('«完成\n未完成»');
  });

  it('保留縮排', () => {
    expect(run(toggleBulletList, '  巢狀|')).toBe('  - 巢狀|');
  });

  it('引用', () => {
    expect(run(toggleQuote, '一句話|')).toBe('> 一句話|');
  });

  it('空行：游標放在清單符號後面，可以直接打字', () => {
    expect(run(toggleBulletList, '|')).toBe('- |');
    expect(run(toggleOrderedList, '|')).toBe('1. |');
    expect(run(toggleTaskList, '|')).toBe('- [ ] |');
    expect(run(toggleQuote, '|')).toBe('> |');
  });

  it('空行有縮排：游標放在清單符號後面', () => {
    expect(run(toggleBulletList, '  |')).toBe('  - |');
  });

  it('游標在行首：游標跟著移到清單符號後面', () => {
    expect(run(toggleTaskList, '|買牛奶')).toBe('- [ ] |買牛奶');
  });

  it('取消清單時游標不會跑到行首以外的地方', () => {
    expect(run(toggleBulletList, '- |')).toBe('|');
  });

  it('選取結束在下一行行首時，不包含那一行（那一行是文字，中間補空行，見下方「懶惰續行」）', () => {
    expect(run(toggleBulletList, '«一\n»二')).toBe('- «一\n\n»二');
  });
});

describe('插入', () => {
  it('選取文字變成連結，游標放在網址的位置', () => {
    expect(run(insertLink, '«Obsidian»')).toBe('[Obsidian](|)');
  });

  it('沒有選取：游標放在連結文字的位置', () => {
    expect(run(insertLink, '|')).toBe('[|]()');
  });

  it('內部連結（手機工具列）：沒有選取時插入 [[]]、游標在中間；有選取時包起來、游標在後面', () => {
    expect(run(insertWikilink, '見 |')).toBe('見 [[|]]');
    expect(run(insertWikilink, '見 «筆記A» 吧')).toBe('見 [[筆記A]]| 吧');
  });

  it('空行插入程式碼區塊', () => {
    expect(run(insertCodeBlock, '|')).toBe('```\n|\n```');
  });

  it('在有文字的行插入區塊，會另起一段', () => {
    expect(run(insertCodeBlock, '文字|')).toBe('文字\n\n```\n|\n```');
  });

  it('分隔線插在檔案開頭：先空一行，避免被當成屬性（frontmatter）', () => {
    expect(run(insertHorizontalRule, '|')).toBe('\n---\n|');
    expect(run(insertHorizontalRule, '|下一段')).toBe('\n---\n|\n\n下一段');
  });

  it('分隔線緊接在文字下方的空行：先空一行，避免上一行變成標題', () => {
    expect(run(insertHorizontalRule, '文字\n|')).toBe('文字\n\n---\n|');
  });

  it('表格緊接在文字下方的空行：先空一行，表格才會成立', () => {
    expect(run(insertTable, '文字\n|')).toBe('文字\n\n| «欄位» | 欄位 |\n| --- | --- |\n|  |  |');
  });

  it('表格下一行有文字：後面空一行，避免文字被併進表格', () => {
    expect(run(insertTable, '|\n下一段')).toBe('| «欄位» | 欄位 |\n| --- | --- |\n|  |  |\n\n下一段');
  });

  it('Callout 下一行有文字：後面空一行，避免文字被併進 Callout', () => {
    expect(run(insertCallout, '|\n下一段')).toBe('> [!note] |\n> \n\n下一段');
  });

  it('上一行是空行時不再多空一行', () => {
    expect(run(insertTable, '文字\n\n|')).toBe('文字\n\n| «欄位» | 欄位 |\n| --- | --- |\n|  |  |');
  });

  it('選取的行包進程式碼區塊', () => {
    expect(run(insertCodeBlock, '«a = 1\nb = 2»')).toBe('```|\na = 1\nb = 2\n```');
  });

  it('表格：選取第一個欄位名稱方便直接改', () => {
    expect(run(insertTable, '|')).toBe('| «欄位» | 欄位 |\n| --- | --- |\n|  |  |');
  });

  it('Callout', () => {
    expect(run(insertCallout, '|')).toBe('> [!note] |\n> ');
  });

  it('選取的行包進 Callout', () => {
    expect(run(insertCallout, '«一\n二»')).toBe('> [!note]\n> «一\n> 二»');
  });
});

/**
 * 懶惰續行（2026-10-23 使用者回報：只選第一行按「引用」，下面幾行也變成引用）：
 * 下一行是一般文字時補一個空行，下一行原本就屬於同一個區塊（或是空行）時不補。
 */
describe('只把選取的行變成引用、Callout、清單（不會把下一行併進去）', () => {
  it('引用：下一行是文字時補空行，游標留在原本那一行', () => {
    expect(run(toggleQuote, 'fsf|\nfsg\nees')).toBe('> fsf|\n\nfsg\nees');
  });

  it('引用：選取一行的整段文字', () => {
    expect(run(toggleQuote, '«fsf»\nfsg')).toBe('> «fsf»\n\nfsg');
  });

  it('引用：下一行是空行或本來就是引用時不補', () => {
    expect(run(toggleQuote, 'fsf|\n\nfsg')).toBe('> fsf|\n\nfsg');
    expect(run(toggleQuote, 'fsf|\n> 引用')).toBe('> fsf|\n> 引用');
  });

  it('Callout：下一行是文字時補空行', () => {
    expect(run(insertCallout, '«fsf»\nfsg')).toBe('> [!note]\n> «fsf»\n\nfsg');
  });

  it('清單、待辦：下一行是文字時補空行；下一行是清單項目時不補', () => {
    expect(run(toggleBulletList, '一|\n二')).toBe('- 一|\n\n二');
    expect(run(toggleTaskList, '一|\n- 二')).toBe('- [ ] 一|\n- 二');
  });

  it('取消引用時不動其他行', () => {
    expect(run(toggleQuote, '> fsf|\nfsg')).toBe('fsf|\nfsg');
  });

  it('解析結果：只有第一行在引用裡', () => {
    const doc = apply(toggleQuote, 'fsf|\nfsg\nees')?.doc.toString() ?? '';
    const quotes: string[] = [];
    markdownLanguage.parser.parse(doc).iterate({
      enter: (node) => void (node.name === 'Blockquote' && quotes.push(doc.slice(node.from, node.to))),
    });
    expect(quotes).toEqual(['> fsf']);
  });
});

describe('用 CommonMark／GFM 解析器確認解讀結果（和 Obsidian 相同的標準）', () => {
  // markdownLanguage 含 GFM（表格、刪除線、待辦），與 Obsidian 採用的標準相同
  const parser = markdownLanguage.parser;

  /** 套用指令後解析整份文件，回傳出現的語法節點名稱 */
  function nodesAfter(command: FormatCommand, source: string): Set<string> {
    const names = new Set<string>();
    parser.parse(apply(command, source)?.doc.toString() ?? '').iterate({ enter: (node) => void names.add(node.name) });
    return names;
  }

  it('分隔線插在文字下方：是分隔線，不會把上一行變成標題', () => {
    const nodes = nodesAfter(insertHorizontalRule, '文字\n|');
    expect(nodes.has('HorizontalRule')).toBe(true);
    expect(nodes.has('SetextHeading2')).toBe(false);
  });

  it('表格插在文字下方：成為表格', () => {
    expect(nodesAfter(insertTable, '文字\n|').has('Table')).toBe(true);
  });

  it('粗體、刪除線、行內程式碼都被正確解讀', () => {
    expect(nodesAfter(toggleBold, '前 «粗體» 後').has('StrongEmphasis')).toBe(true);
    expect(nodesAfter(toggleStrikethrough, '«刪除»').has('Strikethrough')).toBe(true);
    expect(nodesAfter(toggleInlineCode, '«code»').has('InlineCode')).toBe(true);
  });

  it('中文前後直接加粗體符號也能解讀（不需要空格）', () => {
    expect(nodesAfter(toggleBold, '前«粗體»後').has('StrongEmphasis')).toBe(true);
  });

  it('待辦、編號清單、引用', () => {
    expect(nodesAfter(toggleTaskList, '買牛奶|').has('Task')).toBe(true);
    expect(nodesAfter(toggleOrderedList, '一|').has('OrderedList')).toBe(true);
    expect(nodesAfter(toggleQuote, '一句話|').has('Blockquote')).toBe(true);
  });
});
