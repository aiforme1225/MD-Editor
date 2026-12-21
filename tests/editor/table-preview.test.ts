import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { obsidianMarkdown } from '../../src/editor/markdown-ext';
import {
  cellEdit,
  cellRanges,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  parseModel,
  parseTable,
  serializePreserving,
  serializeTable,
  setAlign,
  splitRow,
  tablePreview,
} from '../../src/editor/table-preview';

describe('splitRow', () => {
  it('去掉頭尾的 | 並去除空白', () => {
    expect(splitRow('| 欄位 | 欄位 |')).toEqual(['欄位', '欄位']);
  });

  it('沒有頭尾的 | 也可以', () => {
    expect(splitRow('a | b')).toEqual(['a', 'b']);
  });

  it('跳脫的 \\| 是儲存格內容', () => {
    expect(splitRow('| a \\| b | c |')).toEqual(['a | b', 'c']);
  });

  it('空儲存格', () => {
    expect(splitRow('|  |  |')).toEqual(['', '']);
  });
});

describe('parseTable', () => {
  it('表頭、對齊與內容', () => {
    expect(parseTable('| 左 | 中 | 右 |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |')).toEqual({
      header: ['左', '中', '右'],
      align: ['left', 'center', 'right'],
      rows: [['1', '2', '3']],
    });
  });

  it('每列儲存格數量對齊表頭（多的捨棄、少的補空白）', () => {
    expect(parseTable('| a | b |\n| --- | --- |\n| 1 |\n| 1 | 2 | 3 |')?.rows).toEqual([
      ['1', ''],
      ['1', '2'],
    ]);
  });

  it('不到兩行不是表格', () => {
    expect(parseTable('| a |')).toBeNull();
  });
});

describe('tablePreview（F-ED-2）', () => {
  const table = '| 欄位 | 欄位 |\n| --- | --- |\n|  |  |';
  const doc = `上面\n\n${table}\n\n下面`;

  function tables(cursor: number) {
    const state = EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [obsidianMarkdown(), tablePreview] });
    ensureSyntaxTree(state, state.doc.length, 5000);
    // 語法樹解析完成後再觸發一次更新，讓 StateField 用完整的語法樹重算
    const updated = state.update({ selection: EditorSelection.cursor(cursor) }).state;
    const ranges: string[] = [];
    const iter = updated.field(tablePreview).iter();
    while (iter.value) {
      ranges.push(doc.slice(iter.from, iter.to));
      iter.next();
    }
    return ranges;
  }

  it('游標不在表格裡：整個表格換成畫好的表格', () => {
    expect(tables(doc.length)).toEqual([table]);
  });

  it('游標在表格的原始碼上：仍然畫成表格（和 Obsidian 一樣直接在儲存格裡編輯）', () => {
    expect(tables(doc.indexOf('欄位'))).toEqual([table]);
  });
});

describe('cellRanges', () => {
  it('每格內容的位置（不含前後空白）', () => {
    const line = '| ab | c |';
    expect(cellRanges(line).map((r) => line.slice(r.from, r.to))).toEqual(['ab', 'c']);
  });

  it('空儲存格的位置在「| 」後面', () => {
    expect(cellRanges('|  |  |')).toEqual([
      { from: 2, to: 2 },
      { from: 5, to: 5 },
    ]);
  });

  it('跳脫的 \\| 不是分隔符號', () => {
    const line = '| a \\| b | c |';
    expect(cellRanges(line).map((r) => line.slice(r.from, r.to))).toEqual(['a \\| b', 'c']);
  });
});

describe('cellEdit：只改那一格，其他字元原封不動', () => {
  const source = '|a|b|\n|---|---|\n| 1 |  |';
  const apply = (row: number, column: number, text: string) => {
    const edit = cellEdit(source, row, column, text);
    return edit ? source.slice(0, edit.from) + edit.insert + source.slice(edit.to) : null;
  };

  it('改表頭', () => {
    expect(apply(0, 1, '名稱')).toBe('|a|名稱|\n|---|---|\n| 1 |  |');
  });

  it('在空儲存格打字', () => {
    expect(apply(1, 1, 'x')).toBe('|a|b|\n|---|---|\n| 1 | x |');
  });

  it('清空儲存格', () => {
    expect(apply(1, 0, '')).toBe('|a|b|\n|---|---|\n|  |  |');
  });

  it('| 會被跳脫、換行變成空白', () => {
    expect(apply(1, 0, 'a|b\nc')).toBe('|a|b|\n|---|---|\n| a\\|b c |  |');
  });

  it('內容沒變時不產生變更', () => {
    expect(cellEdit(source, 1, 0, ' 1 ')).toBeNull();
  });

  it('這一列的儲存格比表頭少：在列尾補上', () => {
    const short = '| a | b | c |\n| --- | --- | --- |\n| 1 |';
    const edit = cellEdit(short, 1, 2, 'z');
    expect(edit && short.slice(0, edit.from) + edit.insert + short.slice(edit.to)).toBe(
      '| a | b | c |\n| --- | --- | --- |\n| 1 |  | z |',
    );
  });
});

describe('表格結構的操作', () => {
  const model = parseModel('| a | b |\n| :-- | --- |\n| 1 | 2 |')!;

  it('新增列', () => {
    expect(serializeTable(insertRow(model, 1))).toBe('| a | b |\n| :-- | --- |\n| 1 | 2 |\n|  |  |');
    expect(serializeTable(insertRow(model, 0))).toBe('| a | b |\n| :-- | --- |\n|  |  |\n| 1 | 2 |');
  });

  it('新增欄', () => {
    expect(serializeTable(insertColumn(model, 2))).toBe('| a | b |  |\n| :-- | --- | --- |\n| 1 | 2 |  |');
    expect(serializeTable(insertColumn(model, 0))).toBe('|  | a | b |\n| --- | :-- | --- |\n|  | 1 | 2 |');
  });

  it('刪除列、刪除欄', () => {
    expect(serializeTable(deleteRow(model, 0))).toBe('| a | b |\n| :-- | --- |');
    expect(serializeTable(deleteColumn(model, 0))).toBe('| b |\n| --- |\n| 2 |');
  });

  it('至少保留一欄', () => {
    const single = parseModel('| a |\n| --- |')!;
    expect(deleteColumn(single, 0)).toBe(single);
  });

  it('對齊', () => {
    expect(parseTable(serializeTable(setAlign(model, 1, 'center')))?.align).toEqual(['left', 'center']);
    expect(parseTable(serializeTable(setAlign(model, 0, 'right')))?.align).toEqual(['right', null]);
  });

  it('不會改到原本的 model', () => {
    insertRow(model, 0);
    insertColumn(model, 0);
    expect(serializeTable(model)).toBe('| a | b |\n| :-- | --- |\n| 1 | 2 |');
  });

  it('儲存格的跳脫寫法照抄', () => {
    const escaped = parseModel('| a \\| b |\n| --- |')!;
    expect(serializeTable(insertRow(escaped, 0))).toBe('| a \\| b |\n| --- |\n|  |');
  });
});

describe('引用或 Callout 裡的表格（第 4 批審查）', () => {
  const quoted = '> | 項目 | 狀態 |\n> | --- | --- |\n> | 一 | 好 |';

  it('前綴 `> ` 不算儲存格', () => {
    expect(parseTable(quoted)).toMatchObject({ header: ['項目', '狀態'], rows: [['一', '好']] });
    expect(parseTable('> > | a |\n> > | - |')?.header).toEqual(['a']);
  });

  it('改一格：位置加上前綴，前綴原封不動', () => {
    const edit = cellEdit(quoted, 1, 1, '很好');
    expect(edit).not.toBeNull();
    const next = quoted.slice(0, edit!.from) + edit!.insert + quoted.slice(edit!.to);
    expect(next).toBe('> | 項目 | 狀態 |\n> | --- | --- |\n> | 一 | 很好 |');
  });

  it('插入列：新的一列也帶前綴，原本的行照抄', () => {
    const model = parseModel(quoted)!;
    expect(serializePreserving(quoted, insertRow(model, 1))).toBe(`${quoted}\n> |  |  |`);
  });
});

describe('改變結構時保留沒變的行（規格書 3.4）', () => {
  const aligned = '| 名稱   | 數量 |\n| :----- | ---: |\n| 蘋果   |    3 |\n| 香蕉   |   12 |';
  const model = parseModel(aligned)!;

  it('插入列：只有新的一列是新寫的，其他行（含對齊空白）照抄', () => {
    expect(serializePreserving(aligned, insertRow(model, 1))).toBe(
      '| 名稱   | 數量 |\n| :----- | ---: |\n| 蘋果   |    3 |\n|  |  |\n| 香蕉   |   12 |',
    );
  });

  it('刪除列：其他行照抄', () => {
    expect(serializePreserving(aligned, deleteRow(model, 0))).toBe('| 名稱   | 數量 |\n| :----- | ---: |\n| 香蕉   |   12 |');
  });

  it('改對齊：只有分隔列改變', () => {
    expect(serializePreserving(aligned, setAlign(model, 0, 'center'))).toBe(
      '| 名稱   | 數量 |\n| :---: | ---: |\n| 蘋果   |    3 |\n| 香蕉   |   12 |',
    );
  });
});
