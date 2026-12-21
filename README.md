# MD-Editor

**繁體中文** ｜ [English](README.en.md) ｜ [日本語](README.ja.md) ｜ [한국어](README.ko.md)

在 Google 雲端硬碟網頁版直接開啟、編輯 Obsidian 筆記（`.md`）的瀏覽器編輯器。

在沒有安裝 Obsidian 的電腦上，對雲端硬碟裡的 `.md` 檔按右鍵就能編輯，修改會自動存回雲端硬碟。介面與說明有繁體中文、英文、日文、韓文。

![編輯器畫面](screenshots/desktop.png)

## 功能

- **接近 Obsidian 的編輯手感**：即時預覽、原始碼、閱讀三種模式；表格可以直接點儲存格編輯
- **連結與瀏覽**：`[[雙向連結]]` 與自動完成、反向連結、檔案樹、快速切換、全文搜尋、大綱、書籤
- **Obsidian 語法**：Callout、嵌入、標籤、屬性、數學公式、Mermaid、註腳
- **自動儲存**：離線時先存在瀏覽器；別的裝置改過同一篇時會提示比對，不會直接覆蓋
- **手機與電腦都能用**：深淺色主題、字體大小、可自訂的格式工具列
- **四種介面語言**：繁體中文、English、日本語、한국어，依瀏覽器自動選擇，也可以自己切換

<img src="screenshots/mobile.png" alt="手機畫面" width="280">

## 安全原則

Vault 永遠以 Obsidian 為主，MD-Editor 只做「編輯」和「建立」：

- 不寫入 `.obsidian` 資料夾，也不在 vault 裡建立任何 App 專用的檔案
- 程式裡沒有刪除、移動、重新命名檔案的功能
- 瀏覽、搜尋、建立索引都只讀不寫；存檔只更新你正在編輯的那一篇
- 沒有後端伺服器，也沒有追蹤或廣告；筆記只在你的瀏覽器和 Google 雲端硬碟之間傳輸
- 登入憑證只放在記憶體，不寫進瀏覽器儲存空間

這些規則有自動化測試把關（`tests/safety/`）。即使如此，第一次用在真正的筆記前，**請先備份 vault**。

## 開始使用

**這個專案不提供公用網站**，要架設自己的一份：需要一個免費的網站空間，以及自己申請的 Google OAuth 用戶端 ID。

| 文件 | 內容 |
|---|---|
| **[架站說明](docs/架站說明.md)** | 從零開始：部署網站、Google 申請程序、設定雲端硬碟右鍵選單、疑難排解 |
| **[使用說明書](使用說明書.md)** | 所有功能的操作方式、快捷鍵、常見問題（架好後在網站的 `/help` 也看得到） |

流程摘要：

1. Fork 這個專案，部署到 Cloudflare Pages（建置指令 `npm run build`，輸出目錄 `dist`）
2. 用拿到的網址向 Google 申請用戶端 ID。只有自己用時可選「個人模式」，免審查
3. 把用戶端 ID 填入環境變數 `VITE_GOOGLE_CLIENT_ID`，重新部署
4. 設定 Drive UI 整合，讓雲端硬碟右鍵的「開啟工具」出現 MD-Editor

## 需要知道的限制

- MD-Editor 需要**讀寫整個雲端硬碟**的權限，才能建立檔案樹、搜尋與反向連結。請只使用自己架設或信任的網站
- 不是多人即時共編：兩人同時改同一篇時，後存的人要在衝突畫面選擇
- 不支援 Obsidian 外掛
- 筆記要靠你原本的同步工具（例如 Google 雲端硬碟桌面版）才會同步到 Obsidian

## 開發

需要 Node.js 22.12 以上。

```bash
npm ci
cp .env.example .env.local   # 填入 VITE_GOOGLE_CLIENT_ID
npm run dev                  # http://localhost:5173
```

| 指令 | 用途 |
|---|---|
| `npm run dev` | 開發伺服器 |
| `npm run build` | 建置到 `dist/` |
| `npm run check` | 型別檢查 |
| `npm test` | 單元測試 |

技術：TypeScript、Svelte 5、CodeMirror 6、Vite、Google Drive API。

程式註解中的 `S-1`、`F-ED-11`、`N-SEC-4` 這類代號是內部規格的編號：`S` 是 vault 安全規則、`F` 是功能、`N` 是非功能需求。安全規則的內容可以看 `tests/safety/rules.test.ts`。

## 贊助

如果 MD-Editor 對你有幫助，歡迎[請我喝杯咖啡](https://portaly.cc/aiforme1225/support)（[Ko-fi](https://ko-fi.com/aiforme1225)）。

## 授權

[MIT License](LICENSE)。本軟體依「現狀」提供，不負任何擔保責任，使用前請自行備份。

本專案是獨立作品，與 Obsidian、Google、Cloudflare 沒有從屬或合作關係，各名稱與商標屬於其擁有者。
