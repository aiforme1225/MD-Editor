/**
 * 衝突對話框用的逐行差異比對與手動合併（規格書 F-CONF-6），以及載入遠端版本時的最小變更（F-CONF-4）。
 * 只比對、不自動合併：每一段不同的地方都由使用者選擇（自動三方合併已捨棄，規格書第 10 章）。
 */

export type DiffHunk =
  | { kind: 'same'; lines: string[] }
  /** mine 是這個頁面上的版本，theirs 是 Drive 上的版本 */
  | { kind: 'change'; mine: string[]; theirs: string[] };

/** 中間段落超過這個大小（行數相乘）就不逐行比對，整段當成一個不同之處，避免卡住畫面 */
const MAX_CELLS = 4_000_000;

/** 逐行比對兩個版本：先去掉相同的開頭與結尾，中間用最長共同子序列（LCS）對齊 */
export function diffLines(mine: string, theirs: string): DiffHunk[] {
  const a = mine.split('\n');
  const b = theirs.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const hunks: DiffHunk[] = [];
  const pushSame = (lines: string[]) => {
    if (lines.length === 0) return;
    const last = hunks.at(-1);
    if (last?.kind === 'same') last.lines.push(...lines);
    else hunks.push({ kind: 'same', lines: [...lines] });
  };
  const pushChange = (mineLines: string[], theirLines: string[]) => {
    if (mineLines.length === 0 && theirLines.length === 0) return;
    const last = hunks.at(-1);
    if (last?.kind === 'change') {
      last.mine.push(...mineLines);
      last.theirs.push(...theirLines);
    } else {
      hunks.push({ kind: 'change', mine: [...mineLines], theirs: [...theirLines] });
    }
  };

  pushSame(a.slice(0, start));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
    pushChange(midA, midB);
  } else {
    // lcs[i][j]：midA[i..] 與 midB[j..] 的最長共同子序列長度
    const width = m + 1;
    const lcs = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] =
          midA[i] === midB[j]
            ? (lcs[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(lcs[(i + 1) * width + j] ?? 0, lcs[i * width + j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        pushSame([midA[i] ?? '']);
        i++;
        j++;
      } else if (j < m && (i === n || (lcs[i * width + j + 1] ?? 0) >= (lcs[(i + 1) * width + j] ?? 0))) {
        pushChange([], [midB[j] ?? '']);
        j++;
      } else {
        pushChange([midA[i] ?? ''], []);
        i++;
      }
    }
  }
  pushSame(a.slice(endA));
  return hunks;
}

/**
 * 每一段不同之處要用哪個版本：
 * mine＝我的、theirs＝Drive 上的、both＝兩者都要（我的在前）、bothTheirsFirst＝兩者都要（我的在後，Drive 上的在前）
 */
export type MergeChoice = 'mine' | 'theirs' | 'both' | 'bothTheirsFirst';

/** 合併結果每一行的來源：same＝兩邊相同、mine＝來自我的、theirs＝來自 Drive 上的 */
export type LineOrigin = 'same' | 'mine' | 'theirs';

export interface MergeResult {
  text: string;
  /** 每一行的來源（和 text 的行一一對應），合併結果上色用 */
  origins: LineOrigin[];
  /** 每一處不同在合併結果裡從第幾行開始（從 0 起算），點上方的「第 N 處不同」時捲過去用 */
  starts: number[];
}

/**
 * 依每一段的選擇組出合併結果，並記下每一行來自哪個版本；choices 依序對應每個 change 段落，沒指定的用 mine。
 * 一處不同選了「用我的」但我的這邊沒有內容（例如 Drive 上多出幾行），那一處在結果裡就是 0 行。
 */
export function mergeWithOrigins(hunks: DiffHunk[], choices: MergeChoice[]): MergeResult {
  const lines: string[] = [];
  const origins: LineOrigin[] = [];
  const starts: number[] = [];
  const add = (list: string[], origin: LineOrigin) => {
    lines.push(...list);
    for (let i = 0; i < list.length; i++) origins.push(origin);
  };
  let index = 0;
  for (const hunk of hunks) {
    if (hunk.kind === 'same') {
      add(hunk.lines, 'same');
      continue;
    }
    starts.push(lines.length);
    const choice = choices[index++] ?? 'mine';
    if (choice === 'mine') add(hunk.mine, 'mine');
    else if (choice === 'theirs') add(hunk.theirs, 'theirs');
    else if (choice === 'both') (add(hunk.mine, 'mine'), add(hunk.theirs, 'theirs'));
    else (add(hunk.theirs, 'theirs'), add(hunk.mine, 'mine'));
  }
  return { text: lines.join('\n'), origins, starts };
}

/** 依每一段的選擇組出合併結果（只要文字） */
export function mergeHunks(hunks: DiffHunk[], choices: MergeChoice[]): string {
  return mergeWithOrigins(hunks, choices).text;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/**
 * 從 before 變成 after 的最小變更（只取代中間不同的部分），
 * 載入遠端版本時編輯器的游標與捲動位置可以跟著保留。內容相同時回傳 null。
 */
export function minimalChange(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  let prefix = 0;
  const limit = Math.min(before.length, after.length);
  while (prefix < limit && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  // 不要切在一個字（surrogate pair）的中間
  if (prefix > 0 && isHighSurrogate(before.charCodeAt(prefix - 1))) prefix--;
  let suffix = 0;
  while (
    suffix < limit - prefix &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) {
    suffix++;
  }
  if (suffix > 0 && isLowSurrogate(before.charCodeAt(before.length - suffix))) suffix--;
  return { from: prefix, to: before.length - suffix, insert: after.slice(prefix, after.length - suffix) };
}
