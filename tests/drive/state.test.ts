import { describe, expect, it } from 'vitest';
import { openUrl, parseDriveCreate, parseDriveState } from '../../src/drive/state';

const encode = (value: unknown) => JSON.stringify(value);

describe('parseDriveState：檔案 ID 格式', () => {
  it('檔案 ID 有英數字、-、_ 以外的字元：拒絕（避免拼進網址）', () => {
    expect(parseDriveState(encode({ ids: ['a/../../x?u=1'], action: 'open' }))).toMatchObject({ ok: false });
    expect(parseDriveState(encode({ ids: ['abc_DEF-123'], action: 'open' }))).toMatchObject({ ok: true });
  });
});

describe('parseDriveState（F-OPEN-2）', () => {
  it('解析 Drive「開啟工具」傳來的 state', () => {
    const result = parseDriveState(
      encode({ ids: ['file123'], action: 'open', userId: 'user456', resourceKeys: { file123: 'key789' } }),
    );
    expect(result).toEqual({
      ok: true,
      state: { action: 'open', fileId: 'file123', userId: 'user456', resourceKey: 'key789' },
    });
  });

  it('URLSearchParams 解碼後的字串可以直接解析', () => {
    const query = `state=${encodeURIComponent(encode({ ids: ['a'], action: 'open', userId: 'u' }))}`;
    const result = parseDriveState(new URLSearchParams(query).get('state'));
    expect(result).toMatchObject({ ok: true, state: { fileId: 'a', userId: 'u', resourceKey: null } });
  });

  it('沒有 userId、resourceKeys 時以 null 表示', () => {
    expect(parseDriveState(encode({ ids: ['a'], action: 'open' }))).toEqual({
      ok: true,
      state: { action: 'open', fileId: 'a', userId: null, resourceKey: null },
    });
  });

  it('resourceKeys 只取這個檔案的', () => {
    const result = parseDriveState(encode({ ids: ['a'], action: 'open', resourceKeys: { b: 'other' } }));
    expect(result).toMatchObject({ ok: true, state: { resourceKey: null } });
  });

  it.each([
    ['沒有 state', null],
    ['空字串', ''],
    ['不是 JSON', '{ids:'],
    ['不是物件', encode(['a'])],
    ['沒有檔案 ID', encode({ action: 'open' })],
    ['空的檔案 ID', encode({ ids: [''], action: 'open' })],
    ['一次多個檔案', encode({ ids: ['a', 'b'], action: 'open' })],
    ['建立檔案（由 parseDriveCreate 處理）', encode({ action: 'create', folderId: 'f' })],
  ])('%s → 不能開啟', (_label, raw) => {
    expect(parseDriveState(raw)).toMatchObject({ ok: false });
  });
});

describe('parseDriveCreate（Drive「新增」選單，F-OPEN-8）', () => {
  it('讀出資料夾與帳號；不是建立的請求或資料夾 ID 格式不對時是 null', () => {
    expect(parseDriveCreate(encode({ action: 'create', folderId: 'folder_1-A', userId: 'u1' }))).toEqual({ folderId: 'folder_1-A', userId: 'u1' });
    expect(parseDriveCreate(encode({ action: 'create', folderId: 'f' }))).toEqual({ folderId: 'f', userId: null });
    expect(parseDriveCreate(encode({ action: 'open', ids: ['a'] }))).toBeNull();
    expect(parseDriveCreate(encode({ action: 'create', folderId: '../x' }))).toBeNull();
    expect(parseDriveCreate('壞掉')).toBeNull();
  });
});

describe('openUrl', () => {
  const roundTrip = (url: string) => parseDriveState(new URL(url, 'https://example.com').searchParams.get('state'));

  it('組出的網址可以再解析回同一個檔案', () => {
    const state = { fileId: 'abc', userId: 'u1', resourceKey: 'key' };
    expect(openUrl(state).startsWith('/open?state=')).toBe(true);
    expect(roundTrip(openUrl(state))).toEqual({ ok: true, state: { action: 'open', ...state } });
  });

  it('沒有帳號與 resource key', () => {
    const state = { fileId: 'abc', userId: null, resourceKey: null };
    expect(roundTrip(openUrl(state))).toEqual({ ok: true, state: { action: 'open', ...state } });
  });
});
