# 測試用 Vault（規格書 3.7、11.3 節）

`vault/` 是模擬的 Obsidian Vault，給單元測試與端對端測試使用。開發期間所有寫入測試都只能對這裡（或 Drive 上的測試用 Vault 副本）進行，不碰真正的 Vault。

**檔案內容要逐位元組保持原樣**：`.gitattributes` 已設定 `tests/fixtures/** -text`，git 不會轉換換行字元。不要用會自動整理格式的編輯器存這些檔案；要新增特殊格式的檔案（CRLF、BOM、非 UTF-8），請用程式寫入精確的位元組。

| 位置 | 涵蓋內容 |
|---|---|
| `.obsidian/` | `app.json`（最短路徑、wikilink、附件資料夾「附件」）、`daily-notes.json`、`templates.json`、`appearance.json` |
| `首頁.md` | 各種連結形式：資料夾、副檔名、標題、區塊、別名、同頁標題、未建立的筆記、Markdown 連結、URL 編碼、特殊字元檔名、圖片與筆記嵌入 |
| `會議記錄.md`、`專案/會議記錄.md` | 同名但在不同資料夾（歧義連結） |
| `專案/子資料夾/深層筆記.md` | 相對路徑連結 |
| `Readme 範例.md` | 連結大小寫和檔名不同 |
| `檔名 有空白.md`、`特殊字元 (A&B) 'quote'.md` | 空白與特殊字元檔名 |
| `讀書筆記.md` | frontmatter（含行內註解）、標題、區塊 ID、螢光、註解、標籤、待辦、註腳、表格 |
| `語法/` | Callout、LaTeX、Mermaid、程式碼區塊、Dataview、行內欄位、Templater、HTML 註解 |
| `格式/` | CRLF、BOM、BOM＋CRLF、行尾空白與 Tab、沒有檔尾換行、NFD 內容、空白檔案、換行混用（可編輯，存檔時統一成占多數的 CRLF）；唯讀案例：Big5（非 UTF-8） |
| `附件/範例圖片.png` | 1×1 PNG |
| `日記/`、`範本/` | 日記與範本功能 |

尚未涵蓋：NFD 檔名（macOS 的 git 預設會把檔名轉成 NFC，放進 repo 會在不同電腦上不一致，改在單元測試中用程式產生）、多種 `app.json` 設定組合（讀取設定的功能做到時，在單元測試中用程式產生）。
