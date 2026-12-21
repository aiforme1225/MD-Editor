import { describe, expect, it } from 'vitest';
import { checkBeforeSave, checkShrink, type GuardInput } from '../../src/sync/save-guard';

const base: GuardInput = {
  loaded: true,
  editable: true,
  baseText: '0123456789',
  text: '0123456789 新增',
  baseMd5: 'md5-a',
  remoteMd5: 'md5-a',
};

describe('checkBeforeSave（F-SAVE-9）', () => {
  it('一般修改可以寫入', () => {
    expect(checkBeforeSave(base)).toEqual({ action: 'write' });
  });

  it('檔案還沒完整載入，不寫入（S-12）', () => {
    expect(checkBeforeSave({ ...base, loaded: false })).toEqual({ action: 'block', reason: 'not-loaded' });
  });

  it('唯讀檔，不寫入（S-13）', () => {
    expect(checkBeforeSave({ ...base, editable: false })).toEqual({ action: 'block', reason: 'read-only' });
  });

  it('內容沒有變更，不發出寫入請求（規格書 3.4）', () => {
    expect(checkBeforeSave({ ...base, text: base.baseText })).toEqual({ action: 'skip', reason: 'unchanged' });
  });

  it('遠端已被其他裝置修改，不寫入（S-15、F-CONF-2）', () => {
    expect(checkBeforeSave({ ...base, remoteMd5: 'md5-b' })).toEqual({ action: 'block', reason: 'remote-changed' });
  });

  it('遠端衝突優先於防誤清空：就算使用者確認過也不寫', () => {
    expect(checkBeforeSave({ ...base, text: '', remoteMd5: 'md5-b', confirmed: true })).toMatchObject({
      action: 'block',
      reason: 'remote-changed',
    });
  });

  it('存成空白要先確認（S-14）', () => {
    expect(checkBeforeSave({ ...base, text: '' })).toMatchObject({ action: 'confirm', reason: 'emptied' });
  });

  it('使用者確認後才寫入', () => {
    expect(checkBeforeSave({ ...base, text: '', confirmed: true })).toEqual({ action: 'write' });
  });
});

describe('checkBeforeSave：缺少內容雜湊', () => {
  it('兩邊都沒有雜湊：無法確認，不寫入（不能當成沒變，S-15）', () => {
    expect(checkBeforeSave({ ...base, baseMd5: undefined, remoteMd5: undefined })).toEqual({ action: 'block', reason: 'unverifiable' });
  });

  it('只有一邊有雜湊：無法確認，不寫入（不當成衝突）', () => {
    expect(checkBeforeSave({ ...base, baseMd5: undefined })).toEqual({ action: 'block', reason: 'unverifiable' });
    expect(checkBeforeSave({ ...base, remoteMd5: undefined })).toEqual({ action: 'block', reason: 'unverifiable' });
  });
});

describe('checkShrink（S-14）', () => {
  it('原本就是空白的檔案，不需要確認', () => {
    expect(checkShrink('', '')).toBeNull();
    expect(checkShrink('', 'a')).toBeNull();
  });

  it('存成只有空白字元也算清空', () => {
    expect(checkShrink('內容', ' \n')).toMatchObject({ reason: 'emptied' });
  });

  it('刪掉 80% 以內不需要確認', () => {
    expect(checkShrink('a'.repeat(100), 'a'.repeat(20))).toBeNull();
  });

  it('刪掉超過 80% 要確認', () => {
    expect(checkShrink('a'.repeat(100), 'a'.repeat(19))).toMatchObject({ reason: 'large-deletion', removedRatio: 0.81 });
  });

  it('內容變多不需要確認', () => {
    expect(checkShrink('a', 'abc')).toBeNull();
  });

  it('原本只有換行或空白：清掉不需要確認', () => {
    expect(checkShrink('\n', '')).toBeNull();
    expect(checkShrink('  \n\n', '')).toBeNull();
  });
});
