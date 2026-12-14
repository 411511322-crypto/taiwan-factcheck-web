/**
 * Safe web article fetcher and HTML metadata/content extractor.
 * Includes SSRF protections against private/loopback network targets.
 */

const dns = require('dns').promises;
const net = require('net');
const cheerio = require('cheerio');
const { cleanHeadline, decodeHtmlEntities } = require('./keywords');

const MAX_HTML_BYTES = 3 * 1024 * 1024; // 3 MB
const FETCH_TIMEOUT_MS = 12000;

/**
 * Determine whether an IPv4 or IPv6 address belongs to private/reserved ranges.
 * @param {string} ip
 * @returns {boolean}
 */
function isPrivateIp(ip) {
  if (!ip) return true;
  const normalized = ip.replace(/^::ffff:/i, '');

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }

  if (net.isIPv6(normalized)) {
    const lower = normalized.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe80')) return true; // Link-local
    return false;
  }

  return true;
}

/**
 * Validate external URL and verify resolved DNS IP is not private/loopback.
 * @param {string} rawUrl
 * @returns {Promise<URL>}
 */
async function validateExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('網址格式不正確，請確認包含 https:// 或 http://');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('僅支援 http 或 https 網址');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('不允許存取本機或內部網路網址');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('不允許存取私有 IP 位址');
    }
    return parsed;
  }

  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`無法解析網域名稱：${host}`);
  }

  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('目標網址解析至受限制的內部網路位址');
  }

  return parsed;
}

/**
 * Extract JSON-LD NewsArticle / Article metadata if present.
 * @param {import('cheerio').CheerioAPI} $
 */
function extractJsonLd($) {
  const result = {};
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      const items = Array.isArray(parsed) ? parsed : [parsed, ...(parsed['@graph'] || [])];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const t = String(item['@type'] || '');
        if (/Article|NewsArticle|Report|BlogPosting/i.test(t)) {
          result.title = result.title || item.headline || item.name;
          result.description = result.description || item.description;
          result.publishedAt = result.publishedAt || item.datePublished || item.dateModified;
          if (!result.author && item.author) {
            result.author = Array.isArray(item.author)
              ? item.author.map((a) => a?.name || a).filter(Boolean).join(', ')
              : item.author.name || (typeof item.author === 'string' ? item.author : '');
          }
          if (!result.siteName && item.publisher?.name) {
            result.siteName = item.publisher.name;
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });
  return result;
}

/**
 * Extract readable main content from HTML using cheerio.
 * @param {string} html
 * @param {string} finalUrl
 */
function parseArticleHtml(html, finalUrl) {
  const $ = cheerio.load(html);
  const jsonLd = extractJsonLd($);

  const meta = (selector) => $(selector).attr('content')?.trim() || '';

  const rawTitle =
    meta('meta[property="og:title"]') ||
    meta('meta[name="twitter:title"]') ||
    jsonLd.title ||
    $('h1').first().text().trim() ||
    $('title').first().text().trim();

  const description =
    meta('meta[property="og:description"]') ||
    meta('meta[name="description"]') ||
    jsonLd.description ||
    '';

  const siteName =
    meta('meta[property="og:site_name"]') ||
    jsonLd.siteName ||
    new URL(finalUrl).hostname.replace(/^www\./, '');

  const publishedAt =
    meta('meta[property="article:published_time"]') ||
    meta('meta[name="pubdate"]') ||
    meta('meta[name="publishdate"]') ||
    $('time[datetime]').first().attr('datetime') ||
    jsonLd.publishedAt ||
    '';

  const author =
    meta('meta[name="author"]') ||
    meta('meta[property="article:author"]') ||
    jsonLd.author ||
    '';

  // Remove non-content elements before extracting paragraph text
  $('script, style, noscript, iframe, svg, nav, footer, header, aside, form, .advertisement, .ads').remove();

  const candidates = [];
  const selectors = ['article p', 'main p', '[itemprop="articleBody"] p', '.article-content p', '.story p', 'p'];
  for (const sel of selectors) {
    const texts = [];
    $(sel).each((_, el) => {
      const txt = decodeHtmlEntities($(el).text());
      if (txt.length >= 20 && !/訂閱|版權所有|延伸閱讀|相關新聞|Copyright/i.test(txt)) {
        texts.push(txt);
      }
    });
    if (texts.join('').length >= 120) {
      candidates.push(...texts);
      break;
    }
    if (sel === 'p' && texts.length) {
      candidates.push(...texts);
    }
  }

  const uniqueParagraphs = [...new Set(candidates)];
  const body = uniqueParagraphs.join('\n').slice(0, 6000);

  return {
    url: finalUrl,
    domain: new URL(finalUrl).hostname.replace(/^www\./, '').toLowerCase(),
    title: cleanHeadline(rawTitle || description.slice(0, 60)),
    rawTitle: decodeHtmlEntities(rawTitle),
    description: decodeHtmlEntities(description),
    siteName: decodeHtmlEntities(siteName),
    publishedAt: publishedAt.trim(),
    author: decodeHtmlEntities(author),
    body: body || decodeHtmlEntities(description)
  };
}

/**
 * Fetch and parse a news URL with redirect validation and timeout.
 * @param {string} rawUrl
 */
async function fetchAndExtractArticle(rawUrl) {
  const safeUrl = await validateExternalUrl(rawUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('讀取新聞網站逾時，請稍後再試，或改用「貼上新聞文字」模式');
    }
    throw new Error(`無法連線至該新聞網址：${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (response.url) {
    await validateExternalUrl(response.url);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      throw new Error(
        `目標網站阻擋自動擷取（HTTP ${response.status}）。建議您直接複製該篇新聞標題與內文，切換至「貼上新聞文字」頁籤進行查核。`
      );
    }
    throw new Error(`目標網站回傳錯誤狀態碼：HTTP ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    throw new Error(`此網址並非網頁文章（Content-Type: ${contentType || '未知'}）`);
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_HTML_BYTES) {
    throw new Error('網頁內容過大，無法自動解析');
  }

  const html = Buffer.from(buffer).toString('utf-8');
  const article = parseArticleHtml(html, response.url || safeUrl.toString());

  if (!article.title && !article.body) {
    throw new Error('無法從該網頁擷取到足夠的新聞標題或內文，建議改用「貼上新聞文字」模式。');
  }

  return article;
}

module.exports = {
  validateExternalUrl,
  parseArticleHtml,
  fetchAndExtractArticle
};
