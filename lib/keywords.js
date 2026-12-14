/**
 * Utilities for cleaning news titles, extracting search keywords for TFC,
 * and scoring textual relevance between a news item and fact-check reports.
 */

const MEDIA_PREFIX_RE = /^(?:快訊|獨家|即時|更新|影|圖|直擊|不斷更新|網傳|假訊息|注意|急轉|瘋傳)[／/：:\s]+/g;
const SITE_SUFFIX_RE = /\s*[|\-–—_]\s*(?:聯合新聞網|自由時報電子報|自由時報|中時新聞網|ETtoday新聞雲|ETtoday|TVBS新聞網|三立新聞網|SETN|東森新聞|民視新聞網|中央社|CNA|公視新聞網|PTS|華視新聞|台視新聞|鏡週刊|風傳媒|關鍵評論網|Yahoo奇摩新聞|LINE TODAY|BBC News 中文|台灣事實查核中心).*$/i;

const STOP_CHUNKS = new Set([
  '台灣', '臺灣', '新聞', '報導', '表示', '指出', '曝光', '最新', '消息',
  '網友', '社群', '流傳', '影片', '照片', '畫面', '內容', '真的', '假的',
  '其實', '如何', '為什麼', '怎麼', '什麼', '這個', '那個', '一個', '自己',
  '我們', '他們', '今天', '昨日', '近日', '目前', '已經', '可能', '應該',
  '沒有', '不是', '就是', '還是', '因為', '所以', '但是', '不過', '如果',
  '這樣', '這麼', '非常', '相關', '進行', '出現', '發生', '發現', '認為'
]);

/**
 * Decode common HTML entities into plain text.
 * @param {string} input
 * @returns {string}
 */
function decodeHtmlEntities(input = '') {
  return String(input)
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip HTML tags and decode entities.
 * @param {string} html
 * @returns {string}
 */
function stripHtml(html = '') {
  return decodeHtmlEntities(String(html).replace(/<[^>]*>/g, ' '));
}

/**
 * Normalize a news headline by removing common media prefixes and site suffixes.
 * @param {string} title
 * @returns {string}
 */
function cleanHeadline(title = '') {
  return decodeHtmlEntities(title)
    .replace(MEDIA_PREFIX_RE, '')
    .replace(SITE_SUFFIX_RE, '')
    .replace(/【[^】]{1,14}】/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract salient tokens (quoted claims, alphanumeric codes, and CJK segments)
 * suitable for querying TFC WordPress search and scoring matches.
 * @param {string} text
 * @returns {string[]}
 */
function extractTokens(text = '') {
  const cleaned = cleanHeadline(text);
  const tokens = [];
  const seen = new Set();

  const addToken = (tok) => {
    const t = tok.trim();
    if (t.length < 2 || STOP_CHUNKS.has(t) || seen.has(t.toLowerCase())) return;
    seen.add(t.toLowerCase());
    tokens.push(t);
  };

  // Quoted claims often contain the exact rumor wording
  const quoteMatches = cleaned.match(/[「『"]([^」』"]{2,24})[」』"]/g) || [];
  for (const q of quoteMatches) {
    addToken(q.slice(1, -1));
  }

  // Alphanumeric terms (e.g., mRNA, PJ.2.1, COVID-19, 74%, AI)
  const alphaMatches = cleaned.match(/[A-Za-z0-9][A-Za-z0-9.\-%]{1,20}/g) || [];
  for (const a of alphaMatches) {
    addToken(a);
  }

  // Split CJK runs on common Chinese grammatical particles and punctuation
  const cjkRuns = cleaned
    .replace(/[「」『』"'()（）[\]【】《》！？。，、；：…,.!?;:/\\|]/g, ' ')
    .split(/[\s的了是在有和與及對將被讓把向從給到嗎呢啊吧呀]+/)
    .map((s) => s.trim())
    .filter((s) => /[\u4e00-\u9fff]/.test(s));

  for (const seg of cjkRuns) {
    if (seg.length >= 2 && seg.length <= 12) {
      addToken(seg);
    } else if (seg.length > 12) {
      // Slice long CJK segments into overlapping 4-char windows
      for (let i = 0; i <= seg.length - 4; i += 3) {
        addToken(seg.slice(i, i + 4));
      }
    }
  }

  return tokens;
}

/**
 * Build up to 3 concise search query strings for querying TFC.
 * @param {string} title
 * @param {string} body
 * @returns {string[]}
 */
function buildSearchQueries(title = '', body = '') {
  const queries = [];
  const seen = new Set();
  const pushQuery = (q) => {
    const trimmed = q.trim();
    if (trimmed.length >= 2 && !seen.has(trimmed)) {
      seen.add(trimmed);
      queries.push(trimmed);
    }
  };

  const titleTokens = extractTokens(title);
  if (titleTokens.length >= 2) {
    pushQuery(titleTokens.slice(0, 4).join(' '));
  } else if (titleTokens.length === 1) {
    pushQuery(titleTokens[0]);
  }

  // Fallback with first ~280 chars of body if title is short or missing
  const bodyTokens = extractTokens(body.slice(0, 400));
  const combined = [...new Set([...titleTokens.slice(0, 2), ...bodyTokens.slice(0, 3)])];
  if (combined.length >= 2) {
    pushQuery(combined.slice(0, 4).join(' '));
  }

  // Individual highest-signal token (e.g., quoted rumor or specific noun/code)
  for (const tok of [...titleTokens, ...bodyTokens]) {
    if (queries.length >= 3) break;
    if (tok.length >= 3) pushQuery(tok);
  }

  return queries.slice(0, 3);
}

/**
 * Build a set of character bigrams for fuzzy CJK/text similarity.
 * @param {string} str
 * @returns {Set<string>}
 */
function toBigrams(str = '') {
  const norm = str
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
  const set = new Set();
  for (let i = 0; i < norm.length - 1; i++) {
    set.add(norm.slice(i, i + 2));
  }
  return set;
}

/**
 * Compute relevance score (0-100) between the input news and a TFC report.
 * Combines token overlap and character-bigram containment.
 * @param {{ title: string, text: string }} news
 * @param {{ title: string, excerpt: string }} report
 * @returns {number}
 */
function scoreReportRelevance(news, report) {
  const newsHeadline = cleanHeadline(news.title || news.text.slice(0, 120));
  const newsTokens = extractTokens(`${newsHeadline} ${news.text.slice(0, 400)}`);
  const reportText = `${report.title} ${report.excerpt}`.toLowerCase();

  if (!newsTokens.length || !reportText) return 0;

  let tokenHits = 0;
  for (const tok of newsTokens.slice(0, 14)) {
    if (reportText.includes(tok.toLowerCase())) {
      tokenHits += tok.length >= 4 ? 1.4 : 1;
    }
  }
  const tokenRatio = Math.min(1, tokenHits / Math.max(3, Math.min(newsTokens.length, 6)));

  const newsBigrams = toBigrams(newsHeadline);
  const reportBigrams = toBigrams(`${report.title} ${report.excerpt}`);
  let bigramOverlap = 0;
  for (const bg of newsBigrams) {
    if (reportBigrams.has(bg)) bigramOverlap++;
  }
  const bigramContainment = newsBigrams.size > 0 ? bigramOverlap / newsBigrams.size : 0;

  // Title-to-title bigram check gives strong boost when headlines describe the same rumor
  const reportTitleBigrams = toBigrams(report.title);
  let titleOverlap = 0;
  for (const bg of newsBigrams) {
    if (reportTitleBigrams.has(bg)) titleOverlap++;
  }
  const titleContainment = newsBigrams.size > 0 ? titleOverlap / newsBigrams.size : 0;

  const raw = (tokenRatio * 0.45 + bigramContainment * 0.30 + titleContainment * 0.25) * 100;
  return Math.min(100, Math.round(raw));
}

module.exports = {
  decodeHtmlEntities,
  stripHtml,
  cleanHeadline,
  extractTokens,
  buildSearchQueries,
  scoreReportRelevance
};
