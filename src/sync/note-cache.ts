/**
 * 筆記快取：切換分頁或筆記時，先顯示上次讀到的內容，不用等 Drive 下載（2026-11-01 使用者要求加快切換，原本約 2～3 秒）。
 *
 * - 存的是 Drive 上的**原始位元組**＋中繼資料（不是解析後的文字），解碼後 BOM、換行方式都和原檔一樣，
 *   存回時照樣位元組保真（鐵則 S-11、S-13）
 * - 兩層：記憶體（這個分頁、最近 30 篇，切回剛看過的筆記最快）＋ IndexedDB（附件快取 blobs 同一個 store，
 *   鍵加上 `note:` 前綴；重新整理、下次打開也能用）。公用電腦模式的索引只在記憶體，不會寫進 IndexedDB
 * - 快取可能是舊的：編輯器主畫面顯示後會在背景向 Drive 核對（中繼資料的內容雜湊），核對完成前不存檔；
 *   就算核對前就存檔，存檔前的安全檢查（S-12）也會比對 Drive 上的版本，不會蓋掉別的裝置的修改
 * - 只放在這台電腦（IndexedDB／記憶體），不在 Vault 建立任何檔案；登出並清除本機資料時一併刪除
 */
import type { FileMeta } from '../drive/client';

export interface CachedNote {
  meta: FileMeta;
  bytes: Uint8Array;
}

/** 持久層（IndexedDB 的 blobs store）需要的方法，測試時可以換成假的 */
export interface NoteCacheBacking {
  getLatestBlob(id: string): Promise<{ md5: string; blob: Blob } | null>;
  putBlob(id: string, md5: string, blob: Blob): Promise<void>;
}

const KEY_PREFIX = 'note:';
const MEMORY_LIMIT = 30;

/** 中繼資料和位元組包成一個 Blob：前 4 個位元組是中繼資料 JSON 的長度，接著是 JSON，再來是筆記原始位元組 */
export function packNote(note: CachedNote): Blob {
  const header = new TextEncoder().encode(JSON.stringify(note.meta));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.length);
  // 複製一份成一般的 ArrayBuffer（型別上 Uint8Array 可能接在 SharedArrayBuffer 上，Blob 不接受）
  return new Blob([length, header, new Uint8Array(note.bytes)]);
}

export async function unpackNote(blob: Blob): Promise<CachedNote | null> {
  const all = new Uint8Array(await blob.arrayBuffer());
  if (all.length < 4) return null;
  const headerLength = new DataView(all.buffer, all.byteOffset, 4).getUint32(0);
  if (4 + headerLength > all.length) return null;
  try {
    const meta = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + headerLength))) as FileMeta;
    if (typeof meta?.id !== 'string') return null;
    return { meta, bytes: all.slice(4 + headerLength) };
  } catch {
    return null;
  }
}

export class NoteCache {
  /** Map 保持插入順序：讀到或存入時移到最後，超過上限從最前面（最久沒用的）刪 */
  private readonly memory = new Map<string, CachedNote>();

  constructor(
    private readonly backing: NoteCacheBacking | null,
    private readonly limit = MEMORY_LIMIT,
  ) {}

  /** 讀出快取；沒有（或讀取失敗）時回傳 null，呼叫端照原本的方式從 Drive 下載 */
  async get(fileId: string): Promise<CachedNote | null> {
    const hit = this.memory.get(fileId);
    if (hit) {
      this.remember(fileId, hit);
      return hit;
    }
    try {
      const record = await this.backing?.getLatestBlob(KEY_PREFIX + fileId);
      if (!record) return null;
      const note = await unpackNote(record.blob);
      // 雜湊對不上（存入時出錯）就當作沒有
      if (!note || note.meta.id !== fileId || (note.meta.md5Checksum ?? '') !== record.md5) return null;
      this.remember(fileId, note);
      return note;
    } catch {
      return null;
    }
  }

  /** 存入（從 Drive 讀到、存回 Drive 之後）；寫入 IndexedDB 失敗不影響使用 */
  put(note: CachedNote): void {
    // 沒有雜湊就不快取；記憶體裡這篇的舊版本也要丟掉，免得下次先顯示舊內容
    if (!note.meta.md5Checksum) {
      this.memory.delete(note.meta.id);
      return;
    }
    this.remember(note.meta.id, note);
    void this.backing?.putBlob(KEY_PREFIX + note.meta.id, note.meta.md5Checksum, packNote(note)).catch(() => undefined);
  }

  /** 只清記憶體（登出時；IndexedDB 由登出流程整個刪除） */
  clear(): void {
    this.memory.clear();
  }

  private remember(fileId: string, note: CachedNote) {
    this.memory.delete(fileId);
    this.memory.set(fileId, note);
    while (this.memory.size > this.limit) {
      const oldest = this.memory.keys().next().value;
      if (oldest === undefined) break;
      this.memory.delete(oldest);
    }
  }
}
