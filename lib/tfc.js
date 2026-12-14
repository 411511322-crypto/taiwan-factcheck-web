/**
 * Client for Taiwan FactCheck Center (https://tfc-taiwan.org.tw/)
 * Uses TFC's public WordPress REST API (`fact-check-reports` and `posts`).
 */

const { buildSearchQueries, scoreReportRelevance, stripHtml, decodeHtmlEntities } = require('./keywords');

const TFC_BASE = 'https://tfc-taiwan.org.tw';
const TFC_REPORTS_API = `${TFC_BASE}/wp-json/wp/v2/fact-check-reports`;
const TFC_POSTS_API = `${TFC_BASE}/wp-json/wp/v2/posts`;
const CACHE_TTL_MS = 5 * 60 * 1000;

const cache = new Map();

/**
 * Simple in-memory TTL cache getter/setter.
 */
function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (cache.size > 200) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

/**
 * Fetch JSON from TFC WordPress REST API with timeout.
 * @param {string} url
 */
async function fetchTfcJson(url) {
  const cached = getCached(url);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'TaiwanFactCheckAssistant/1.0 (+https://tfc-taiwan.org.tw/)',
        Accept: 'application/json'
      }
    });
    if (!res.ok) {
      throw new Error(`TFC API HTTP ${res.status}`);
    }
    const data = await res.json();
    setCached(url, data);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalize a raw TFC WordPress report object into a clean summary.
 * @param {object} item
 */
function normalizeReport(item) {
  const classification = item?.taxonomy_info?.['fact-check-report-classification']?.[0]?.label || '';
  const category = item?.taxonomy_info?.['fact-check-report-type']?.[0]?.label || '';
  const title = decodeHtmlEntities(item?.title?.rendered || '');
  const excerpt = stripHtml(item?.excerpt?.rendered || '');

  // Fallback verdict parsing from title if taxonomy_info isn't attached (e.g. standard posts)
  let verdict = classification;
  if (!verdict) {
    const match = title.match(/【(錯誤|部分錯誤|事實釐清|易生誤解|證據不足|正確|闢謠TOP10)】/);
    verdict = match ? match[1] : '相關查核/專欄';
  }

  return {
    id: item.id,
    title,
    link: item.link,
    date: (item.date || '').slice(0, 10),
    verdict,
    category: category || '事實查核',
    excerpt: excerpt.slice(0, 260),
    relevanceScore: 0
  };
}

/**
 * Fetch latest fact-check reports from TFC.
 * @param {number} limit
 */
async function fetchRecentTfcReports(limit = 8) {
  const url = `${TFC_REPORTS_API}?per_page=${Math.min(20, limit)}`;
  const raw = await fetchTfcJson(url);
  return Array.isArray(raw) ? raw.map(normalizeReport) : [];
}

/**
 * Search TFC fact-check reports matching a news article or text.
 * Runs multiple extracted keyword queries in parallel and ranks by relevance.
 * @param {{ title: string, text: string }} news
 */
async function searchTfcForNews(news) {
  const queries = buildSearchQueries(news.title, news.text);

  if (!queries.length) {
    return { queriesUsed: [], matches: [], bestMatch: null };
  }

  const resultsById = new Map();
  const requests = queries.map(async (q) => {
    const encoded = encodeURIComponent(q);
    try {
      const reports = await fetchTfcJson(`${TFC_REPORTS_API}?search=${encoded}&per_page=6`);
      if (Array.isArray(reports)) {
        for (const item of reports) {
          if (!resultsById.has(item.id)) {
            resultsById.set(item.id, normalizeReport(item));
          }
        }
      }
    } catch {
      // Ignore individual query failure so remaining queries can still succeed
    }
  });

  await Promise.all(requests);

  // If no reports matched, also try top query on general TFC posts (e.g. 闢謠TOP10 / 議題觀察)
  if (resultsById.size === 0 && queries[0]) {
    try {
      const encoded = encodeURIComponent(queries[0]);
      const posts = await fetchTfcJson(`${TFC_POSTS_API}?search=${encoded}&per_page=4&_fields=id,date,link,title,excerpt`);
      if (Array.isArray(posts)) {
        for (const item of posts) {
          if (!resultsById.has(item.id)) {
            resultsById.set(item.id, normalizeReport(item));
          }
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  const ranked = [...resultsById.values()]
    .map((report) => ({
      ...report,
      relevanceScore: scoreReportRelevance(news, report)
    }))
    .filter((r) => r.relevanceScore >= 18)
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, 5);

  const bestMatch = ranked[0] && ranked[0].relevanceScore >= 32 ? ranked[0] : null;

  return {
    queriesUsed: queries,
    matches: ranked,
    bestMatch,
    manualSearchUrl: `${TFC_BASE}/?s=${encodeURIComponent(queries[0] || news.title || '')}`
  };
}

module.exports = {
  TFC_BASE,
  fetchRecentTfcReports,
  searchTfcForNews
};
