/**
 * Express server for Taiwan Fact-Check Web App.
 * Listens on 0.0.0.0 so devices on the same network (phones, tablets, PCs)
 * can connect, and exports `app` for serverless platforms like Vercel.
 */

const path = require('path');
const express = require('express');
const { analyzeNewsInput } = require('./lib/analyzer');
const { fetchRecentTfcReports } = require('./lib/tfc');
const { getLanUrls } = require('./lib/network');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

app.use(express.json({ limit: '512kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'taiwan-factcheck-web',
    tfcSource: 'https://tfc-taiwan.org.tw/',
    serverAiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY)
  });
});

app.get('/api/network-info', (req, res) => {
  const isServerless = Boolean(process.env.VERCEL || process.env.RENDER);
  const hostHeader = req.get('host') || `localhost:${PORT}`;
  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';

  res.json({
    isCloud: isServerless,
    currentOrigin: `${protocol}://${hostHeader}`,
    lanUrls: isServerless ? [] : getLanUrls(PORT)
  });
});

app.get('/api/recent', async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 8;
    const reports = await fetchRecentTfcReports(limit);
    res.json({ ok: true, reports });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: `暫時無法取得台灣事實查核中心最新報告：${err.message}`
    });
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    const result = await analyzeNewsInput(req.body || {});
    res.json({ ok: true, data: result });
  } catch (err) {
    const status = err.statusCode || 422;
    res.status(status).json({
      ok: false,
      error: err.message || '查核過程發生錯誤'
    });
  }
});

// Fallback to index.html for SPA-friendly direct access
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    const lanUrls = getLanUrls(PORT);
    console.log(`\n✅ 台灣新聞真偽查核網站已啟動`);
    console.log(`   本機網址：http://localhost:${PORT}`);
    if (lanUrls.length) {
      console.log(`   同 Wi-Fi 手機／其他裝置連線網址：`);
      for (const item of lanUrls) {
        console.log(`   - ${item.url} (${item.interface})`);
      }
    }
    console.log(`   資料比對來源：https://tfc-taiwan.org.tw/\n`);
  });
}

module.exports = app;
