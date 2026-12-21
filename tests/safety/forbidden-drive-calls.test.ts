/**
 * 鐵則的靜態檢查：src/ 中不能出現會刪除檔案、改名、移動或修改檔案屬性的 Drive API 呼叫
 * （S-4、S-8、S-10、S-16，規格書第 10 章）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../../src');

/** 相對於 src/ 的路徑，一律用 / 分隔（Windows 的 relative() 會回傳 \，統一後比對才不受作業系統影響） */
const relativeToSrc = (file: string) => relative(SRC, file).split(sep).join('/');

function listSource(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSource(full);
    return /\.(ts|js|svelte)$/.test(entry.name) ? [full] : [];
  });
}

const FORBIDDEN: [string, RegExp][] = [
  ['HTTP DELETE（files.delete 等）', /method\s*:\s*['"`]DELETE['"`]/i],
  ['files.delete', /files\.delete\b/],
  ['清空垃圾桶 emptyTrash', /emptyTrash/],
  ['移到垃圾桶（trashed 欄位）', /['"`]?trashed['"`]?\s*:/],
  ['移動檔案（addParents／removeParents）', /\b(addParents|removeParents)\b/],
  ['自訂屬性（properties／appProperties）', /\bappProperties\b|['"`]properties['"`]\s*:/],
  ['寫入 .obsidian（S-1）', /\.obsidian\/[^'"`\s]*['"`]\s*,\s*\{\s*method/],
];

describe('src/ 不含被禁止的 Drive 操作', () => {
  const files = listSource(SRC);

  it('有掃描到原始碼', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const [label, pattern] of FORBIDDEN) {
    it(`沒有 ${label}`, () => {
      const hits = files
        .filter((file) => pattern.test(readFileSync(file, 'utf8')))
        .map(relativeToSrc);
      expect(hits).toEqual([]);
    });
  }

  it('PATCH 只出現在 drive/client.ts 的 updateContent（原地更新內容）', () => {
    const hits = files
      .filter((file) => /['"`]PATCH['"`]/.test(readFileSync(file, 'utf8')))
      .map(relativeToSrc);
    expect(hits).toEqual(['drive/client.ts']);
  });
});
