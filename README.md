# RE:START 更生社會復歸平台（Vercel + Gemini Demo）

單檔靜態前端搭配 Vercel Serverless Functions，提供更生社會復歸計畫、求職方向搜尋、18 項官方生活支持資源、本機財務管理與 Google Gemini 智慧問答小助理。

## 專案結構

- `public/index.html`：主要前端頁面（含 `noindex` 設定與離線／失敗自動降級的規則導引模式）
- `public/robots.txt`：禁止搜尋引擎抓取示範站
- `api/status.js`：`GET /api/status` 回報是否已設定 Gemini API Key
- `api/chat.js`：`POST /api/chat` 驗證請求、攔截高風險自傷危機、限流並呼叫 Gemini REST API
- `api/reminder.js`：`GET /api/reminder` 動態生成首頁「給自己的小提醒」溫暖語句（伺服器端呼叫 Gemini，離線／失敗自動降級）
- `api/_lib/assistant.js`：系統提示詞、危機偵測、輸入消毒、提醒生成與 Gemini 請求封裝
- `vercel.json`：`api/chat.js` 執行時間與 `X-Robots-Tag: noindex, nofollow` 等安全標頭

## 部署到 Vercel

1. 至 [Google AI Studio](https://aistudio.google.com/apikey) 建立一組 `GEMINI_API_KEY`。
2. 將本專案推送至 GitHub（`.gitignore` 已排除 `.env*` 與 `.vercel`）。
3. 在 [Vercel](https://vercel.com/) 選擇 **Add New → Project** 匯入該 repository（Framework Preset 維持 **Other**，不需設定 Build Command）。
4. 在 Vercel 專案的 **Settings → Environment Variables** 新增：
   - `GEMINI_API_KEY`：填入你的 Google AI Studio API Key（必填）
   - `GEMINI_MODEL`：選填，預設為 `gemini-4-hydrogen`
   - `GEMINI_FALLBACK_MODEL`：選填，主模型遇到 503／429／5xx 或逾時自動備援切換，預設為 `gemini-3.5-flash-lite`（設為 `none` 可關閉）
5. 按下 **Deploy** 即可上線。打開部署網址後，前往「智慧問答小助理」確認右上角狀態顯示為 **AI 已連線**。

## 隱私與安全說明

- 僅將使用者在聊天室主動輸入的文字與最近 6 則對話紀錄送往 `/api/chat`，不會傳送個人復歸計畫、資源收藏或財務紀錄。
- 偵測到立即自傷危機詞彙時，前端與後端都會直接回傳 110／119／1925 官方安全指引，不依賴模型自由生成。
- 建議同時在 Google AI Studio / Google Cloud 設定每日或每月費用上限，避免公開 Demo 連結遭到過度使用。
