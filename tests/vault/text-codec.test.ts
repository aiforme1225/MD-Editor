import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeNote, encodeNote, type NoteFormat } from '../../src/vault/text-codec';

const VAULT = join(import.meta.dirname, '../fixtures/vault');

const utf8 = (text: string) => new TextEncoder().encode(text);
const BOM = Uint8Array.of(0xef, 0xbb, 0xbf);
const withBom = (text: string) => Uint8Array.of(...BOM, ...utf8(text));

function readFixture(path: string): Uint8Array {
  return new Uint8Array(readFileSync(join(VAULT, path)));
}

function listMarkdown(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listMarkdown(full);
    // 路徑一律用 / 分隔（Windows 的 relative() 會回傳 \），下面的 EXCLUDED 才比對得到
    return entry.name.endsWith('.md') ? [relative(VAULT, full).split(sep).join('/')] : [];
  });
}

function decodeEditable(bytes: Uint8Array) {
  const result = decodeNote(bytes);
  if (!result.editable) {
    throw new Error(`預期可以編輯，實際為唯讀：${result.reason}`);
  }
  return result;
}

describe('decodeNote／encodeNote：測試用 Vault 逐位元組來回轉換（鐵則 S-11）', () => {
  // 唯讀的檔案，以及存檔時會統一換行、刻意不保證逐位元組相同的換行混用檔
  const EXCLUDED = new Set(['格式/非 UTF-8（唯讀）.md', '格式/換行混用.md']);
  const files = listMarkdown(VAULT);

  it('測試用 Vault 有足夠的 Markdown 檔', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  for (const file of files.filter((f) => !EXCLUDED.has(f))) {
    it(`${file}：解碼後再編碼，位元組完全相同`, () => {
      const bytes = readFixture(file);
      const { text, format } = decodeEditable(bytes);
      expect(encodeNote(text, format)).toEqual(bytes);
    });
  }
});

describe('decodeNote：偵測檔案格式', () => {
  it('LF、無 BOM', () => {
    const { text, format } = decodeEditable(readFixture('讀書筆記.md'));
    expect(format).toEqual<NoteFormat>({ bom: false, lineEnding: '\n' });
    expect(text.startsWith('---\n')).toBe(true);
  });

  it('CRLF：編輯器拿到的文字只有 LF', () => {
    const { text, format } = decodeEditable(readFixture('格式/CRLF 換行.md'));
    expect(format).toEqual<NoteFormat>({ bom: false, lineEnding: '\r\n' });
    expect(text).not.toContain('\r');
  });

  it('BOM：編輯器拿到的文字不含 BOM', () => {
    const { text, format } = decodeEditable(readFixture('格式/BOM 開頭.md'));
    expect(format).toEqual<NoteFormat>({ bom: true, lineEnding: '\n' });
    expect(text.startsWith('# BOM 開頭')).toBe(true);
  });

  it('BOM 與 CRLF 同時存在', () => {
    const { format } = decodeEditable(readFixture('格式/BOM 與 CRLF.md'));
    expect(format).toEqual<NoteFormat>({ bom: true, lineEnding: '\r\n' });
  });

  it('空白檔案視為 LF、無 BOM', () => {
    const result = decodeEditable(new Uint8Array());
    expect(result.text).toBe('');
    expect(result.format).toEqual<NoteFormat>({ bom: false, lineEnding: '\n' });
  });

  it('只有 BOM 的檔案', () => {
    const result = decodeEditable(BOM);
    expect(result.text).toBe('');
    expect(result.format.bom).toBe(true);
    expect(encodeNote(result.text, result.format)).toEqual(BOM);
  });
});

describe('decodeNote：無法保真的檔案只能唯讀（鐵則 S-13）', () => {
  it('不是有效 UTF-8（Big5）', () => {
    expect(decodeNote(readFixture('格式/非 UTF-8（唯讀）.md'))).toMatchObject({
      editable: false,
      reason: 'invalid-utf8',
    });
  });

  it('含 NUL 位元組視為二進位', () => {
    expect(decodeNote(Uint8Array.of(0x23, 0x00, 0x41))).toMatchObject({ editable: false, reason: 'binary' });
  });

  it('UTF-16 檔案（含 NUL）視為二進位', () => {
    expect(decodeNote(Uint8Array.of(0xff, 0xfe, 0x23, 0x00))).toMatchObject({ editable: false, reason: 'binary' });
  });

  it('PNG 附件視為二進位', () => {
    expect(decodeNote(readFixture('附件/範例圖片.png'))).toMatchObject({ editable: false, reason: 'binary' });
  });

});

describe('換行混用的檔案：可以編輯，存檔時統一換行（S-13，2026-10-21 使用者決定）', () => {
  it('單一換行字元的檔案不算混用', () => {
    expect(decodeEditable(utf8('a\nb\n')).mixedLineEndings).toBe(false);
    expect(decodeEditable(utf8('a\r\nb\r\n')).mixedLineEndings).toBe(false);
    expect(decodeEditable(new Uint8Array()).mixedLineEndings).toBe(false);
  });

  it('測試用 Vault 的混用檔：CRLF 占多數，統一成 CRLF', () => {
    const result = decodeEditable(readFixture('格式/換行混用.md'));
    expect(result.mixedLineEndings).toBe(true);
    expect(result.format.lineEnding).toBe('\r\n');
    expect(result.text).not.toContain('\r');
    expect(encodeNote(result.text, result.format)).toEqual(utf8('# 換行混用\r\n這行是 CRLF。\r\n這行是 LF。\r\n'));
  });

  it('LF 占多數時統一成 LF', () => {
    const result = decodeEditable(utf8('a\nb\nc\r\n'));
    expect(result.format.lineEnding).toBe('\n');
    expect(encodeNote(result.text, result.format)).toEqual(utf8('a\nb\nc\n'));
  });

  it('數量相同時取 LF（和 Obsidian 一致）', () => {
    const result = decodeEditable(utf8('a\r\nb\n'));
    expect(result.format.lineEnding).toBe('\n');
  });

  it('全部用單獨 CR 換行（舊式 Mac）：不算混用，存回時原樣保留 CR（S-11）', () => {
    const result = decodeEditable(utf8('a\rb\r'));
    expect(result.mixedLineEndings).toBe(false);
    expect(result.format.lineEnding).toBe('\r');
    expect(result.text).toBe('a\nb\n');
    expect(encodeNote(result.text, result.format)).toEqual(utf8('a\rb\r'));
  });

  it('單獨的 CR 和其他換行混用：算混用，統一成占多數的那一種', () => {
    const lfMost = decodeEditable(utf8('a\nb\nc\r'));
    expect(lfMost.mixedLineEndings).toBe(true);
    expect(encodeNote(lfMost.text, lfMost.format)).toEqual(utf8('a\nb\nc\n'));
    const crMost = decodeEditable(utf8('a\rb\rc\n'));
    expect(crMost.mixedLineEndings).toBe(true);
    expect(encodeNote(crMost.text, crMost.format)).toEqual(utf8('a\rb\rc\r'));
  });

  it('BOM 照樣保留', () => {
    const result = decodeEditable(withBom('a\r\nb\r\nc\n'));
    expect(result.format).toEqual<NoteFormat>({ bom: true, lineEnding: '\r\n' });
    expect(encodeNote(result.text, result.format)).toEqual(withBom('a\r\nb\r\nc\r\n'));
  });
});

describe('encodeNote：編輯後的內容沿用原本的格式（規格書 3.4 節）', () => {
  it('CRLF 檔案新增的行也使用 CRLF', () => {
    const { text, format } = decodeEditable(utf8('第一行\r\n'));
    const edited = `${text}新增的行\n`;
    expect(encodeNote(edited, format)).toEqual(utf8('第一行\r\n新增的行\r\n'));
  });

  it('BOM 檔案編輯後保留 BOM', () => {
    const { text, format } = decodeEditable(withBom('a\n'));
    expect(encodeNote(`${text}b\n`, format)).toEqual(withBom('a\nb\n'));
  });

  it('沒有檔尾換行的檔案，編輯後也不會自動補上', () => {
    const { text, format } = decodeEditable(utf8('a\nb'));
    expect(encodeNote(`${text}c`, format)).toEqual(utf8('a\nbc'));
  });

  it('行尾空白與 Tab 不會被移除', () => {
    const original = 'a  \nb\t\n';
    const { text, format } = decodeEditable(utf8(original));
    expect(encodeNote(text, format)).toEqual(utf8(original));
  });

  it('NFD 文字不會被轉成 NFC', () => {
    const nfd = 'café'.normalize('NFD');
    const { text, format } = decodeEditable(utf8(nfd));
    expect(text).toBe(nfd);
    expect(text).not.toBe(nfd.normalize('NFC'));
    expect(encodeNote(text, format)).toEqual(utf8(nfd));
  });

  it('文字中的 U+FEFF 不會被誤當成 BOM 移除', () => {
    const original = withBom('﻿a');
    const { text, format } = decodeEditable(original);
    expect(text).toBe('﻿a');
    expect(encodeNote(text, format)).toEqual(original);
  });
});
