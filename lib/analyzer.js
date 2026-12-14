/**
 * Core fact-check orchestration pipeline shared between local Express server
 * and serverless deployments.
 */

const { fetchAndExtractArticle } = require('./scraper');
const { searchTfcForNews } = require('./tfc');
const { evaluateCredibility } = require('./heuristics');
const { runOptionalAiAnalysis } = require('./ai');
const { cleanHeadline } = require('./keywords');

/**
 * Analyze a news URL or pasted text/LINE message.
 * @param {{ mode?: 'url'|'text', url?: string, text?: string, title?: string, ai?: { provider?: string, apiKey?: string } }} payload
 */
async function analyzeNewsInput(payload = {}) {
  const mode = payload.mode === 'text' || (!payload.url && payload.text) ? 'text' : 'url';

  let article;
  if (mode === 'url') {
    const rawUrl = String(payload.url || '').trim();
    if (!rawUrl) {
      const err = new Error('請輸入要查核的新聞網址');
      err.statusCode = 400;
      throw err;
    }
    article = await fetchAndExtractArticle(rawUrl);
  } else {
    const rawText = String(payload.text || '').trim();
    if (rawText.length < 8) {
      const err = new Error('請貼上至少 8 個字的新聞內容或轉傳訊息');
      err.statusCode = 400;
      throw err;
    }
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const derivedTitle = payload.title?.trim() || cleanHeadline(lines[0] || rawText.slice(0, 80));
    article = {
      url: '',
      domain: '',
      title: derivedTitle,
      rawTitle: derivedTitle,
      description: rawText.slice(0, 180),
      siteName: '直接貼上文字',
      publishedAt: '',
      author: '',
      body: rawText.slice(0, 6000)
    };
  }

  const newsInput = {
    mode,
    domain: article.domain,
    title: article.title,
    text: `${article.description || ''}\n${article.body || ''}`,
    author: article.author,
    publishedAt: article.publishedAt
  };

  const tfc = await searchTfcForNews(newsInput);
  const assessment = evaluateCredibility(newsInput, tfc);
  const ai = await runOptionalAiAnalysis(article, tfc, payload.ai || {});

  return {
    checkedAt: new Date().toISOString(),
    mode,
    article: {
      url: article.url,
      domain: article.domain,
      siteName: article.siteName,
      title: article.title,
      publishedAt: article.publishedAt,
      author: article.author,
      snippet: (article.body || article.description || '').slice(0, 420)
    },
    assessment,
    tfc,
    ai
  };
}

module.exports = {
  analyzeNewsInput
};
