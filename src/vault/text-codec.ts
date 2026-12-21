/**
 * 筆記檔案的位元組 ⇄ 文字轉換，負責「位元組保真」（鐵則 S-11、S-13，規格書 3.4 節）。
 *
 * 編輯器內部一律使用 LF 換行的文字；存檔時再換回檔案原本的換行字元並補回 BOM。
 * 對單一換行字元的檔案，`encodeNote(decodeNote(bytes))` 必須和原本的 bytes 完全相同。
 *
 * 例外：換行混用（LF 與 CRLF 同時出現，或有單獨的 CR）的檔案也可以編輯，
 * 但存檔時整份檔案會統一成原本占多數的換行字元（規格書 S-13，使用者 2026-10-21 決定）。
 * 不是有效 UTF-8 或疑似二進位的檔案只能唯讀開啟。
 */

/** LF、CRLF，以及舊 Mac 格式的單獨 CR（少見，但要能原樣存回，鐵則 S-11） */
export type LineEnding = '\n' | '\r\n' | '\r';

export interface NoteFormat {
  /** 檔案開頭有 UTF-8 BOM（EF BB BF） */
  bom: boolean;
  /** 檔案使用的換行字元；沒有任何換行的檔案視為 LF（和 Obsidian 新增檔案一致） */
  lineEnding: LineEnding;
}

export type ReadOnlyReason =
  /** 含 NUL 位元組，疑似二進位檔或 UTF-16 */
  | 'binary'
  /** 不是有效的 UTF-8 */
  | 'invalid-utf8';

export type DecodeResult =
  | {
      editable: true;
      text: string;
      format: NoteFormat;
      /** 換行混用：存檔時會統一成 format.lineEnding，未修改的行的換行字元也可能改變 */
      mixedLineEndings: boolean;
    }
  | { editable: false; reason: ReadOnlyReason; text: null };

const BOM = [0xef, 0xbb, 0xbf] as const;

const strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

/** 把下載下來的檔案內容轉成編輯器用的文字（LF 換行、不含 BOM）。 */
export function decodeNote(bytes: Uint8Array): DecodeResult {
  if (bytes.includes(0x00)) {
    return { editable: false, reason: 'binary', text: null };
  }

  const bom = bytes.length >= 3 && bytes[0] === BOM[0] && bytes[1] === BOM[1] && bytes[2] === BOM[2];

  let raw: string;
  try {
    raw = strictDecoder.decode(bom ? bytes.subarray(3) : bytes);
  } catch {
    return { editable: false, reason: 'invalid-utf8', text: null };
  }

  const crlf = countOccurrences(raw, '\r\n');
  const cr = countOccurrences(raw, '\r');
  const lf = countOccurrences(raw, '\n');

  // 三種換行各有幾個；只出現一種才是單一換行字元
  const loneCr = cr - crlf;
  const loneLf = lf - crlf;
  const mixedLineEndings = [crlf, loneLf, loneCr].filter((count) => count > 0).length > 1;

  // 混用時取占多數的那一種（同數時依 LF、CRLF、CR 的順序，LF 和 Obsidian 一致），讓存檔時被改動的行最少
  const lineEnding: LineEnding =
    loneLf >= crlf && loneLf >= loneCr ? '\n' : crlf >= loneCr ? '\r\n' : '\r';
  const text = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  return { editable: true, text, format: { bom, lineEnding }, mixedLineEndings };
}

/**
 * 把編輯器的文字轉回要上傳的位元組，套用檔案原本的換行字元與 BOM。
 * 不做任何正規化：Unicode 正規化形式（NFC／NFD）、行尾空白、檔尾換行都照文字原樣保留。
 */
export function encodeNote(text: string, format: NoteFormat): Uint8Array<ArrayBuffer> {
  const body = encoder.encode(format.lineEnding === '\n' ? text : text.replaceAll('\n', format.lineEnding));
  if (!format.bom) {
    return body;
  }
  const bytes = new Uint8Array(BOM.length + body.length);
  bytes.set(BOM, 0);
  bytes.set(body, BOM.length);
  return bytes;
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count++;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}
