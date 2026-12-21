import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampFontSize, isPublicComputer, NOTE_FONT_RANGE, prefs, setPublicComputer, UI_FONT_RANGE } from '../../src/ui/prefs';

describe('介面偏好（F-ED-5、F-THEME-2、F-SAVE-10）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('沒有儲存過：用預設值', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(prefs.mode).toBe('live');
    expect(prefs.theme).toBe('system');
    expect(prefs.readOnly).toBe(false);
  });

  it('記住設定', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    prefs.mode = 'source';
    prefs.theme = 'dark';
    prefs.readOnly = true;
    expect([prefs.mode, prefs.theme, prefs.readOnly]).toEqual(['source', 'dark', true]);
  });

  it('瀏覽器禁止網站資料：不會出錯，用預設值', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    });
    prefs.readOnly = true;
    expect(prefs.readOnly).toBe(false);
  });

  it('不認得的值：用預設值', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'weird', setItem: () => undefined });
    expect([prefs.mode, prefs.theme, prefs.readOnly]).toEqual(['live', 'system', false]);
  });
});

describe('手機先用閱讀模式（F-UI-5）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('預設開啟；關掉後記住', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(prefs.mobileReading).toBe(true);
    prefs.mobileReading = false;
    expect(prefs.mobileReading).toBe(false);
    prefs.mobileReading = true;
    expect(prefs.mobileReading).toBe(true);
  });
});

describe('字體大小（F-THEME-5）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('預設 16px；筆記與介面各自記住、互不影響', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect([prefs.noteFontSize, prefs.uiFontSize]).toEqual([16, 16]);
    prefs.noteFontSize = 20;
    expect([prefs.noteFontSize, prefs.uiFontSize]).toEqual([20, 16]);
    prefs.uiFontSize = 14;
    expect([prefs.noteFontSize, prefs.uiFontSize]).toEqual([20, 14]);
  });

  it('超出範圍夾在上下限；不是數字用預設值（介面上限比筆記小，避免版面擠壞）', () => {
    expect(clampFontSize('99', NOTE_FONT_RANGE)).toBe(NOTE_FONT_RANGE.max);
    expect(clampFontSize('99', UI_FONT_RANGE)).toBe(UI_FONT_RANGE.max);
    expect(clampFontSize('3', NOTE_FONT_RANGE)).toBe(NOTE_FONT_RANGE.min);
    expect(clampFontSize('abc', NOTE_FONT_RANGE)).toBe(16);
    expect(clampFontSize(null, UI_FONT_RANGE)).toBe(16);
    expect(clampFontSize('17.6', NOTE_FONT_RANGE)).toBe(18);
    expect(UI_FONT_RANGE.max).toBeLessThan(NOTE_FONT_RANGE.max);
  });
});

describe('公用電腦模式（N-SEC-8）', () => {
  afterEach(() => vi.unstubAllGlobals());

  const memory = () => {
    const store = new Map<string, string>();
    return {
      store,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  };

  it('開啟後，含有筆記名稱的設定（分頁、最近開過、展開的資料夾）只記在這個分頁', () => {
    const local = memory();
    const session = memory();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    setPublicComputer(true);
    expect(isPublicComputer()).toBe(true);
    prefs.setOpenTabs('v', [{ id: 'a', title: '筆記', path: '筆記.md' }]);
    prefs.setRecentFiles('v', ['a']);
    // 最近用過的 vault 有 vault 名稱，手動指定的 vault 也一樣只記在這個分頁（第 5 批審查）
    prefs.setRecentVaults([{ id: 'v', name: '公司機密專案' }]);
    prefs.addManualVault('m');
    prefs.theme = 'dark';
    expect([...local.store.keys()].sort()).toEqual(['md-editor:publicComputer', 'md-editor:theme']);
    expect(prefs.openTabs('v')).toHaveLength(1);
    expect(session.store.has('md-editor:tabs:v')).toBe(true);
    expect(prefs.recentVaults()).toEqual([{ id: 'v', name: '公司機密專案' }]);
    expect(prefs.manualVaults()).toEqual(['m']);
    setPublicComputer(false);
    expect(isPublicComputer()).toBe(false);
  });
});

describe('最近用過的 vault（F-VAULT-3、F-VAULT-4）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('記住清單；移除時一併清掉那個 vault 的分頁、最近開過、展開的資料夾', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('sessionStorage', { ...storage });
    prefs.setRecentVaults([{ id: 'v1', name: '甲' }, { id: 'v2', name: '乙' }]);
    prefs.setOpenTabs('v1', [{ id: 'a', title: 'a', path: 'a.md' }]);
    prefs.setRecentFiles('v1', ['a']);
    prefs.setOpenTabs('v2', [{ id: 'b', title: 'b', path: 'b.md' }]);
    prefs.forgetVault('v1');
    expect(prefs.recentVaults()).toEqual([{ id: 'v2', name: '乙' }]);
    expect(prefs.openTabs('v1')).toEqual([]);
    expect(prefs.recentFiles('v1')).toEqual([]);
    expect(prefs.openTabs('v2')).toHaveLength(1);
  });
});

describe('手動指定的 vault 與首頁自動登入（F-VAULT-4、F-OPEN-10）', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStorage() {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('sessionStorage', { ...storage });
    return store;
  }

  it('手動指定的 vault 只記資料夾 ID；從清單移除時一併忘記', () => {
    stubStorage();
    prefs.addManualVault('v1');
    prefs.addManualVault('v2');
    prefs.addManualVault('v1');
    expect(prefs.manualVaults()).toEqual(['v1', 'v2']);
    prefs.forgetVault('v1');
    expect(prefs.manualVaults()).toEqual(['v2']);
  });

  it('首頁自動登入：記下標記與帳號提示，清除後就不再自動登入', () => {
    stubStorage();
    expect(prefs.homeAccount).toBeNull();
    prefs.homeAccount = { email: 'me@example.com' };
    expect(prefs.homeAccount).toEqual({ email: 'me@example.com' });
    prefs.homeAccount = null;
    expect(prefs.homeAccount).toBeNull();
  });

  it('公用電腦模式不記帳號 email', () => {
    const store = stubStorage();
    setPublicComputer(true);
    prefs.homeAccount = { email: 'me@example.com' };
    expect(prefs.homeAccount).toEqual({ email: null });
    expect(store.has('md-editor:homeEmail')).toBe(false);
    setPublicComputer(false);
  });
});
