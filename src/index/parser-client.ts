/**
 * 把筆記交給 Web Worker 解析（parse.worker.ts）。瀏覽器不支援或 Worker 啟動失敗時，改在目前的執行緒解析，
 * 結果相同，只是大型 vault 第一次建立索引時可能稍微影響打字。
 */
import { type NoteMeta, parseNote } from './parse';

export type ParseNotes = (notes: { id: string; text: string }[]) => Promise<Map<string, NoteMeta>>;

/** 直接在目前的執行緒解析（測試與沒有 Worker 的環境） */
export const parseInThread: ParseNotes = async (notes) => new Map(notes.map((note) => [note.id, parseNote(note.text)]));

export function createWorkerParser(): { parse: ParseNotes; dispose: () => void } {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return { parse: parseInThread, dispose: () => undefined };
  }
  let nextId = 0;
  /** 等待 Worker 回答的請求：記下要解析的筆記，Worker 壞掉時改在目前的執行緒重做 */
  const pending = new Map<number, { notes: { id: string; text: string }[]; resolve: (metas: Map<string, NoteMeta>) => void }>();
  let broken = false;
  /** 等待中的請求全部改在目前的執行緒解析（Worker 出錯、沒回應、或已經關閉） */
  const redoPending = () => {
    const waiting = [...pending.values()];
    pending.clear();
    for (const request of waiting) void parseInThread(request.notes).then(request.resolve);
  };
  worker.onmessage = (event: MessageEvent<{ id: number; metas: { id: string; meta: NoteMeta }[] }>) => {
    const request = pending.get(event.data.id);
    pending.delete(event.data.id);
    request?.resolve(new Map(event.data.metas.map((item) => [item.id, item.meta])));
  };
  worker.onerror = () => {
    // Worker 出錯（例如 CSP 不允許）：之後改在目前的執行緒解析；等待中的請求也立刻改用目前的執行緒重做
    broken = true;
    redoPending();
  };
  const parse: ParseNotes = (notes) => {
    if (broken || !worker) return parseInThread(notes);
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, { notes, resolve });
      worker?.postMessage({ id, notes });
      // 保險：Worker 沒有回應（卡住但沒報錯）時 10 秒後改在目前的執行緒解析
      setTimeout(() => {
        if (!pending.has(id)) return;
        broken = true;
        redoPending();
      }, 10_000);
    });
  };
  return {
    parse,
    dispose: () => {
      worker?.terminate();
      worker = null;
      // 關閉時還在等的請求不能永遠卡住（呼叫端在等它結束）
      redoPending();
    },
  };
}
