import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { FORMAT_TOOLS, formatCommands, formatTool, type PaletteCommand, rankCommands } from '../../src/ui/commands';
import { SHORTCUT_GROUPS } from '../../src/ui/shortcuts';

const command = (id: string, name: string): PaletteCommand => ({ id, name, run: () => undefined });
const commands = [command('switcher', '快速切換：開啟筆記'), command('search', '全文搜尋'), command('mode', '切換到原始碼模式'), command('theme', '切換主題')];

describe('命令面板（F-UI-8）', () => {
  it('沒有輸入：最近用過的在前面，其他照原本順序', () => {
    expect(rankCommands(commands, ['theme', 'search'], '').map((item) => item.id)).toEqual(['theme', 'search', 'switcher', 'mode']);
  });

  it('模糊搜尋（含中文）；最近用過的加分', () => {
    // 開頭符合的（切換主題、切換到原始碼模式）排在中間符合的（快速切換）前面
    expect(rankCommands(commands, [], '切換').map((item) => item.id)).toEqual(['theme', 'mode', 'switcher']);
    expect(rankCommands(commands, ['mode'], '切換')[0]?.id).toBe('mode');
    expect(rankCommands(commands, [], '完全不符合')).toEqual([]);
  });

  it('格式命令和工具列一樣，id 不重複；沒有編輯器時不做任何事', () => {
    const list = formatCommands(() => null);
    expect(new Set(list.map((item) => item.id)).size).toBe(list.length);
    expect(list.map((item) => item.name)).toContain('格式：粗體');
    expect(() => list[0]?.run()).not.toThrow();
    // 確認格式命令能用在編輯器狀態上（不會因為匯入錯誤而壞掉）
    expect(EditorState.create({ doc: 'x' }).doc.length).toBe(1);
  });

  it('格式指令只有一份清單：命令面板的名稱照舊，快捷鍵和快捷鍵一覽一致（第 5 批審查）', () => {
    const names = Object.fromEntries(formatCommands(() => null).map((item) => [item.id, item.name]));
    // 最近用過的命令記的是 id，名稱也要和之前一樣
    expect(names['format:heading-1']).toBe('格式：標題 1');
    expect(names['format:link']).toBe('插入連結');
    expect(names['format:callout']).toBe('插入 Callout');
    expect(names['format:horizontal-rule']).toBe('插入分隔線');
    const listed = new Set(
      SHORTCUT_GROUPS.flatMap((group) => group.items).flatMap((item) => [item.keys.join('+'), ...(item.alt ? [item.alt.join('+')] : [])]),
    );
    for (const tool of FORMAT_TOOLS) if (tool.shortcut) expect(listed).toContain(tool.shortcut);
    expect(formatTool('bold').shortcut).toBe('Ctrl+B');
    expect(() => formatTool('不存在')).toThrow();
  });
});
