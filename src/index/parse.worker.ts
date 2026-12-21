/**
 * vault 索引的 Web Worker（規格書 5.2、6.5 第 5 步）：在背景解析筆記，不影響打字的流暢度。
 * 收到 { id, notes: [{ id, text }] }，回傳 { id, metas: [{ id, meta }] }。
 */
import { parseNote } from './parse';

interface Request {
  id: number;
  notes: { id: string; text: string }[];
}

// 這個檔案只在 Worker 裡執行；tsconfig 的型別是瀏覽器頁面的，這裡只用到 onmessage 與 postMessage
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  const { id, notes } = event.data;
  scope.postMessage({ id, metas: notes.map((note) => ({ id: note.id, meta: parseNote(note.text) })) });
};
