/**
 * Google Drive API v3 的包裝。所有 Drive 存取都集中在這個模組（規格書 5.4、7.2）。
 *
 * 這裡刻意只提供讀取、「原地更新內容」與「建立使用者要求的新筆記或資料夾」：沒有刪除、移到垃圾桶、重新命名、移動，
 * 也不修改檔案屬性（鐵則 S-4、S-10、S-16）。tests/safety/ 會檢查程式碼中沒有這類呼叫。
 */

import { t } from '../i18n';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const META_FIELDS = 'id,name,mimeType,md5Checksum,version,modifiedTime,size,parents';

export interface FileMeta {
  id: string;
  name: string;
  mimeType: string;
  md5Checksum?: string;
  version?: string;
  modifiedTime?: string;
  size?: string;
  parents?: string[];
}

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
const LIST_FIELDS = 'nextPageToken,files(id,name,mimeType,parents,md5Checksum,version,modifiedTime,size)';
const CHANGE_FIELDS =
  'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,parents,md5Checksum,version,modifiedTime,size,trashed))';

/** changes.list 的一筆變更：removed 為 true（或 file.trashed）表示檔案已不存在或移到垃圾桶 */
export interface DriveChange {
  fileId: string;
  removed?: boolean;
  file?: FileMeta & { trashed?: boolean };
}

/** Drive 查詢字串中的文字要跳脫 `\` 與 `'` */
export function quoteQuery(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'DriveError';
  }
}

export class DriveClient {
  constructor(
    private readonly getToken: () => string,
    /** fileId → resourceKey（F-OPEN-4） */
    private readonly resourceKeys: Record<string, string> = {},
  ) {}

  getMetadata(fileId: string): Promise<FileMeta> {
    return this.request(fileId, `${API}/files/${encodeURIComponent(fileId)}?fields=${META_FIELDS}&supportsAllDrives=true`)
      .then((res) => res.json() as Promise<FileMeta>);
  }

  async download(fileId: string): Promise<Uint8Array> {
    const res = await this.request(fileId, `${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /**
   * 原地更新檔案內容（F-SAVE-7、鐵則 S-10）：同一個檔案 ID，只換內容，不改檔名與其他屬性。
   * Content-Type 沿用檔案原本的 mimeType，避免 Drive 順手改掉檔案的類型。
   */
  updateContent(fileId: string, bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<FileMeta> {
    const url = `${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${META_FIELDS}&supportsAllDrives=true`;
    return this.request(fileId, url, {
      method: 'PATCH',
      headers: { 'Content-Type': mimeType },
      body: bytes,
    }).then((res) => res.json() as Promise<FileMeta>);
  }

  /**
   * 列出資料夾裡的檔案（唯讀，F-OPEN-5、F-LINK-4）。只用在 vault 根目錄之下，
   * 以及往上找 vault 根目錄時查詢 `.obsidian` 資料夾（鐵則 S-24）。
   */
  async listChildren(folderId: string, { name, foldersOnly = false }: { name?: string; foldersOnly?: boolean } = {}): Promise<FileMeta[]> {
    const conditions = [`${quoteQuery(folderId)} in parents`, 'trashed = false'];
    if (name !== undefined) conditions.push(`name = ${quoteQuery(name)}`);
    if (foldersOnly) conditions.push(`mimeType = ${quoteQuery(FOLDER_MIME)}`);
    const files: FileMeta[] = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({
        q: conditions.join(' and '),
        fields: LIST_FIELDS,
        pageSize: '1000',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const res = await this.request(folderId, `${API}/files?${params.toString()}`);
      const page = (await res.json()) as { files?: FileMeta[]; nextPageToken?: string };
      files.push(...(page.files ?? []));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return files;
  }

  /**
   * 登入的帳號（about.get，唯讀，F-OPEN-10）：首頁顯示「已登入：email」，並記下 email 當作下次靜默登入的帳號提示。
   */
  async getUser(): Promise<{ email: string; name: string }> {
    const res = await this.request('', `${API}/about?fields=${encodeURIComponent('user(emailAddress,displayName)')}`);
    const body = (await res.json()) as { user?: { emailAddress?: string; displayName?: string } };
    return { email: body.user?.emailAddress ?? '', name: body.user?.displayName ?? '' };
  }

  /**
   * 用一個查詢條件列出檔案（唯讀，F-OPEN-10 的選擇視窗用）：只讀第一頁，最多 limit 筆，
   * 給「與我共用」、檔名搜尋這類不需要全部列完的清單。條件一律加上 trashed = false。
   */
  async query(condition: string, { limit = 200, orderBy = 'folder,name' }: { limit?: number; orderBy?: string } = {}): Promise<FileMeta[]> {
    const params = new URLSearchParams({
      q: `${condition} and trashed = false`,
      fields: LIST_FIELDS,
      pageSize: String(Math.min(limit, 1000)),
      orderBy,
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    const res = await this.request('', `${API}/files?${params.toString()}`);
    const page = (await res.json()) as { files?: FileMeta[] };
    return page.files ?? [];
  }

  /**
   * 取得「變更記錄」的起點（changes.getStartPageToken，唯讀）：vault 索引在第一次列出檔案「之前」先取得，
   * 列出期間發生的變更之後用 listChanges 補上，不會漏掉（規格書 6.5 第 6 步）。
   */
  async getStartPageToken(): Promise<string> {
    const res = await this.request('', `${API}/changes/startPageToken?supportsAllDrives=true`);
    const body = (await res.json()) as { startPageToken?: string };
    if (!body.startPageToken) throw new DriveError(t('Drive 沒有回傳變更記錄的起點'), 500);
    return body.startPageToken;
  }

  /**
   * 列出某個起點之後的所有變更（changes.list，唯讀，規格書 6.5 第 7 步）。會一頁一頁讀到最後，
   * 回傳變更與下一次要用的起點。變更涵蓋使用者整個雲端硬碟，屬於哪個 vault 由呼叫端過濾。
   */
  async listChanges(pageToken: string): Promise<{ changes: DriveChange[]; nextToken: string }> {
    const changes: DriveChange[] = [];
    let token = pageToken;
    for (;;) {
      const params = new URLSearchParams({
        pageToken: token,
        fields: CHANGE_FIELDS,
        pageSize: '1000',
        includeRemoved: 'true',
        spaces: 'drive',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      const res = await this.request('', `${API}/changes?${params.toString()}`);
      const page = (await res.json()) as { changes?: DriveChange[]; nextPageToken?: string; newStartPageToken?: string };
      changes.push(...(page.changes ?? []));
      if (page.newStartPageToken) return { changes, nextToken: page.newStartPageToken };
      if (!page.nextPageToken) return { changes, nextToken: token };
      token = page.nextPageToken;
    }
  }

  /**
   * 建立使用者要求的新筆記（F-LINK-3）：一次上傳檔名、所在資料夾與內容。
   * 不加任何自訂屬性（鐵則 S-4）；檔名與重複檢查由呼叫端先做（S-17～S-20）。
   */
  createFile(name: string, parentId: string, bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<FileMeta> {
    const boundary = `md-editor-${crypto.randomUUID()}`;
    const metadata = JSON.stringify({ name, parents: [parentId], mimeType });
    const encoder = new TextEncoder();
    const head = encoder.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    );
    const tail = encoder.encode(`\r\n--${boundary}--`);
    const body = new Uint8Array(head.length + bytes.length + tail.length);
    body.set(head, 0);
    body.set(bytes, head.length);
    body.set(tail, head.length + bytes.length);
    const url = `${UPLOAD}/files?uploadType=multipart&fields=${META_FIELDS}&supportsAllDrives=true`;
    return this.request(parentId, url, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }).then((res) => res.json() as Promise<FileMeta>);
  }

  /**
   * 建立使用者要求的新資料夾（F-UI-2：檔案樹右鍵「新增資料夾」）。只送名稱、上層資料夾與類型，不加自訂屬性（鐵則 S-4）；
   * 名稱與同名檢查由呼叫端先做（S-17～S-20）。不提供改名、移動、刪除資料夾（第 10 章）。
   */
  createFolder(name: string, parentId: string): Promise<FileMeta> {
    const url = `${API}/files?fields=${META_FIELDS}&supportsAllDrives=true`;
    return this.request(parentId, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ name, parents: [parentId], mimeType: FOLDER_MIME }),
    }).then((res) => res.json() as Promise<FileMeta>);
  }

  private async request(fileId: string, url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.getToken()}`);
    const key = this.resourceKeys[fileId];
    if (key) headers.set('X-Goog-Drive-Resource-Keys', `${fileId}/${key}`);

    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new DriveError(t('Drive API 回應 {0}{1}', res.status, detail ? t('：{0}', detail.slice(0, 200)) : ''), res.status);
    }
    return res;
  }
}
