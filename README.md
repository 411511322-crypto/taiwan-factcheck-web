# 台灣新聞真偽查核站（Taiwan Fact-Check Web）

一個跨裝置響應式網站，只要貼上新聞網址（或直接貼上新聞文字／LINE 轉傳訊息），就能即時比對 **[台灣事實查核中心 (TFC)](https://tfc-taiwan.org.tw/)** 的公開查核報告，並結合來源網域評估、文本風險指標與選填的 AI 深度語意分析，協助快速判斷新聞可信度。

## 主要功能

- **雙模式查核**：支援貼上「新聞網址」自動擷取標題與內文，以及「新聞文字／LINE 轉傳訊息」直接比對（遇到防爬蟲網站時特別實用）。
- **串接台灣事實查核中心（TFC）**：透過 TFC 公開 WordPress REST API 即時搜尋比對 `fact-check-reports`，顯示判定標籤（如「錯誤」、「部分錯誤」、「事實釐清」、「正確」）、吻合度與原文連結。
- **來源與風險指標（免 API Key）**：自動辨識主流媒體、官方網站、社群貼文與高風險內容農場網域，並偵測誇大或催促轉傳字眼。
- **進階 AI 深度查核（選填）**：支援在網頁設定填入自己的 **Google Gemini** 或 **OpenAI** API Key（僅存於瀏覽器 `localStorage`），或於 `.env` 設定，讓 AI 協助拆解主張與對照 TFC 報告。
- **跨裝置使用**：響應式版面設計，支援手機、平板與電腦瀏覽器。

---

## 本機啟動（所有同 Wi-Fi 裝置即可連線）

```bash
npm install
npm start
```

啟動後終端機將會顯示：
- 本機網址：`http://localhost:3000`
- 同 Wi-Fi 其他裝置網址：例如 `http://192.168.x.x:3000`

同一無線網路下的手機或平板，只要在瀏覽器輸入該區網網址即可直接連線使用（網站右上角「📱 跨裝置連線資訊」也會自動列出可複製的網址）。

---

## 讓全球所有裝置連線（公開網址部署方式）

### 方式 1：使用 Windows 內建 SSH 產生臨時公開網址（免安裝、免帳號）
在本機啟動 `npm start` 後，另開一個 PowerShell 視窗執行（首次連線詢問 `Are you sure you want to continue connecting` 時輸入 `yes`）：
```bash
ssh -R 80:localhost:3000 nokey@localhost.run
```
或使用 443 埠的 Pinggy：
```bash
ssh -p 443 -R0:localhost:3000 a.pinggy.io
```
終端機會顯示一個 `https://...` 公開網址，任何手機用 4G/5G 都能直接連上（關閉視窗即停止）。

> 註：若使用 `cloudflared tunnel --url http://localhost:3000` 出現 `status 429: [10000] Tunnelstore request failed`，代表您所在的網路（例如學校或共用 IP）已達 Cloudflare 免帳號 Quick Tunnel 的速率上限，建議改用上方 SSH 指令或部署至 Render／Vercel。

### 方式 2：免費部署至 Render（24 小時公開網址，推薦）
專案已內附 [`render.yaml`](./render.yaml)：
1. 將此專案推上您的 GitHub 倉庫。
2. 登入 [Render](https://render.com/)，選擇 **New + → Blueprint** 或 **Web Service** 連接該倉庫。
3. Build Command 設為 `npm install`，Start Command 設為 `npm start`。
4. 若想全站預設開啟 AI 深度分析，可在 Environment Variables 加上 `GEMINI_API_KEY` 或 `OPENAI_API_KEY`（選填）。

### 方式 3：免費部署至 Vercel
專案已內附 [`vercel.json`](./vercel.json)：
1. 安裝 Vercel CLI 或在 Vercel 網站匯入 GitHub 專案。
2. 執行 `vercel --prod` 或由 Vercel 自動建置部署，即可獲得固定公開 HTTPS 網址。

---

## 測試

```bash
npm test
```
