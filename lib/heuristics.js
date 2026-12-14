/**
 * Source domain reputation and textual risk signal evaluator.
 * Provides transparent auxiliary credibility indicators when TFC has no direct match
 * or alongside TFC reports.
 */

const TRUSTED_FACTCHECK_DOMAINS = new Set([
  'tfc-taiwan.org.tw',
  'mygopen.com',
  'cofacts.tw',
  'factchecklab.org',
  'africacheck.org',
  'snopes.com',
  'politifact.com',
  'reuters.com',
  'apnews.com'
]);

const ESTABLISHED_MEDIA_DOMAINS = new Set([
  'cna.com.tw',
  'pts.org.tw',
  'news.pts.org.tw',
  'udn.com',
  'ltn.com.tw',
  'news.ltn.com.tw',
  'chinatimes.com',
  'ettoday.net',
  'tvbs.com.tw',
  'news.tvbs.com.tw',
  'setn.com',
  'ebc.net.tw',
  'ftvnews.com.tw',
  'cts.com.tw',
  'ttv.com.tw',
  'storm.mg',
  'thenewslens.com',
  'mirrormedia.mg',
  'cw.com.tw',
  'bnext.com.tw',
  'twreporter.org',
  'bbc.com',
  'nytimes.com',
  'nhk.or.jp',
  'focustaiwan.tw',
  'gov.tw'
]);

const SOCIAL_OR_UGC_DOMAINS = new Set([
  'facebook.com',
  'm.facebook.com',
  'fb.com',
  'threads.net',
  'instagram.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'line.me',
  'ptt.cc',
  'dcard.tw',
  'mobile01.com',
  'blogspot.com',
  'wordpress.com'
]);

const CONTENT_FARM_DOMAINS = new Set([
  'kknews.cc',
  'read01.com',
  'buzzhand.com',
  'buzzorange.com',
  'bomb01.com',
  'coco01.net',
  'qiqi.news',
  'mission-tw.com',
  'teepr.com'
]);

const SENSATIONAL_PATTERNS = [
  { re: /(?:趕快傳|快轉傳|分享出去|不轉不是|救人一命|看到快刪|被下架前)/, label: '包含催促轉傳或製造緊迫感字眼', weight: -16 },
  { re: /(?:震驚|驚呆|嚇壞|全面封殺|真相曝光|絕對不能|醫師警告千萬別|100%致癌|必死)/, label: '使用誇大或高度情緒化標題詞彙', weight: -12 },
  { re: /(?:內部消息|聽說|朋友的朋友|某醫院院長說|秘密檔案|不敢報的新聞)/, label: '引用模糊、無法追溯的匿名消息來源', weight: -14 },
  { re: /[！!]{2,}|[？?]{2,}/, label: '重複使用驚嘆號或問號加強情緒渲染', weight: -6 }
];

const CREDIBILITY_PATTERNS = [
  { re: /(?:衛生福利部|疾管署|中央社|警方|法院|教育部|金管會|氣象署|食藥署|外交部|行政院|台北市政府|新北市政府)/, label: '提及具名政府機關或官方單位', weight: +10 },
  { re: /(?:根據.{1,15}(?:研究|報告|統計|調查|公告|聲明))/, label: '引用可追查的研究、統計或官方公告', weight: +8 },
  { re: /\d{4}年\d{1,2}月\d{1,2}日|\d{4}\/\d{1,2}\/\d{1,2}/, label: '包含明確可查核的年月日時間點', weight: +5 }
];

/**
 * Match a domain against a set (supporting subdomains like news.ltn.com.tw or *.gov.tw).
 * @param {string} domain
 * @param {Set<string>} domainSet
 */
function matchesDomainSet(domain, domainSet) {
  if (!domain) return false;
  for (const d of domainSet) {
    if (domain === d || domain.endsWith(`.${d}`)) return true;
  }
  return false;
}

/**
 * Evaluate source domain reputation.
 * @param {string} domain
 */
function evaluateDomain(domain = '') {
  if (!domain) {
    return {
      tier: 'text_only',
      label: '純文字輸入（無來源網址）',
      scoreDelta: 0,
      note: '由於未提供新聞網址，無法檢查網域來源可信度，建議搭配搜尋原始出處。'
    };
  }

  if (matchesDomainSet(domain, TRUSTED_FACTCHECK_DOMAINS)) {
    return {
      tier: 'factcheck',
      label: '專業事實查核 / 國際通訊社',
      scoreDelta: +25,
      note: `網域 ${domain} 屬於事實查核機構或具編輯查證規範之國際通訊社。`
    };
  }

  if (matchesDomainSet(domain, ESTABLISHED_MEDIA_DOMAINS)) {
    return {
      tier: 'established',
      label: '具名主流媒體 / 政府機關網站',
      scoreDelta: +14,
      note: `網域 ${domain} 為常見具名新聞媒體或政府官方網域（仍須留意標題是否斷章取義）。`
    };
  }

  if (matchesDomainSet(domain, CONTENT_FARM_DOMAINS)) {
    return {
      tier: 'content_farm',
      label: '疑似內容農場網域（高風險）',
      scoreDelta: -25,
      note: `網域 ${domain} 常出現未經查證的拼湊文章或誇大標題，建議務必查核原始來源。`
    };
  }

  if (matchesDomainSet(domain, SOCIAL_OR_UGC_DOMAINS)) {
    return {
      tier: 'social',
      label: '社群平台 / 論壇貼文（未經編審）',
      scoreDelta: -10,
      note: `網域 ${domain} 為社群或討論區平台，任何人皆可發文，可信度取決於發文者是否附有原始證據。`
    };
  }

  return {
    tier: 'unknown',
    label: '一般或未收錄網域',
    scoreDelta: 0,
    note: `網域 ${domain} 不在預設媒體或內容農場名單中，建議點擊「關於我們」確認網站主辦單位與記者署名。`
  };
}

/**
 * Combine TFC search results and heuristic signals into an overall assessment.
 * @param {{ mode: 'url'|'text', domain?: string, title: string, text: string, author?: string, publishedAt?: string }} input
 * @param {{ bestMatch: object|null, matches: object[] }} tfcResult
 */
function evaluateCredibility(input, tfcResult) {
  const combinedText = `${input.title || ''}\n${input.text || ''}`;
  const domainInfo = evaluateDomain(input.domain);

  let score = 55 + domainInfo.scoreDelta;
  const signals = [];

  if (input.mode === 'url') {
    if (input.publishedAt) {
      score += 4;
      signals.push({ type: 'positive', text: `網頁標註發布時間：${input.publishedAt.slice(0, 10)}` });
    } else {
      score -= 4;
      signals.push({ type: 'warning', text: '網頁未明確標註發布時間（需注意是否為舊聞重發）' });
    }

    if (input.author) {
      score += 4;
      signals.push({ type: 'positive', text: `有標示作者／記者：${input.author}` });
    } else {
      signals.push({ type: 'neutral', text: '未偵測到明確記者或作者署名' });
    }
  }

  for (const rule of SENSATIONAL_PATTERNS) {
    if (rule.re.test(combinedText)) {
      score += rule.weight;
      signals.push({ type: 'risk', text: rule.label });
    }
  }

  for (const rule of CREDIBILITY_PATTERNS) {
    if (rule.re.test(combinedText)) {
      score += rule.weight;
      signals.push({ type: 'positive', text: rule.label });
    }
  }

  // Adjust prominently if Taiwan FactCheck Center has a direct match
  const best = tfcResult?.bestMatch;
  let verdictCode = 'UNVERIFIED';
  let verdictTitle = '尚無 TFC 直接查核報告・請留意風險指標';
  let verdictSummary = '台灣事實查核中心目前沒有高度吻合的查核報告，以下綜合來源與文本特徵供您參考。';

  if (best) {
    const v = best.verdict;
    if (v === '錯誤') {
      score = Math.min(score, 18);
      verdictCode = 'FALSE';
      verdictTitle = '台灣事實查核中心判定：【錯誤】';
      verdictSummary = `比對到台灣事實查核中心相關報告（吻合度 ${best.relevanceScore}%），該類說法曾被查核判定為「錯誤」。`;
    } else if (v === '部分錯誤' || v === '易生誤解') {
      score = Math.min(score, 38);
      verdictCode = 'MISLEADING';
      verdictTitle = `台灣事實查核中心判定：【${v}】`;
      verdictSummary = `比對到台灣事實查核中心相關報告（吻合度 ${best.relevanceScore}%），內容可能含有錯誤或容易誤導的資訊。`;
    } else if (v === '事實釐清' || v === '證據不足') {
      score = Math.min(Math.max(score, 40), 58);
      verdictCode = 'CONTEXT_NEEDED';
      verdictTitle = `台灣事實查核中心：【${v}】`;
      verdictSummary = `台灣事實查核中心曾針對此議題發布「${v}」報告，建議閱讀完整報告脈絡。`;
    } else if (v === '正確') {
      score = Math.max(score, 85);
      verdictCode = 'TRUE';
      verdictTitle = '台灣事實查核中心判定：【正確】';
      verdictSummary = `比對到台灣事實查核中心報告（吻合度 ${best.relevanceScore}%），判定內容屬實。`;
    }
  } else {
    if (score >= 70) {
      verdictCode = 'LIKELY_CREDIBLE';
      verdictTitle = '來源與結構較完整（仍建議多方查證）';
      verdictSummary = '此內容未在 TFC 找到闢謠紀錄，且來源與文本線索較為正式；仍建議比對兩家以上主流媒體或官方公告。';
    } else if (score <= 40) {
      verdictCode = 'HIGH_RISK';
      verdictTitle = '高度疑似不實或誇大訊息（請勿輕易轉傳）';
      verdictSummary = '雖然 TFC 尚未收錄完全相同的報導，但來源網域或內容出現多項高風險偽訊息特徵。';
    }
  }

  score = Math.max(5, Math.min(98, Math.round(score)));

  return {
    score,
    verdictCode,
    verdictTitle,
    verdictSummary,
    domainInfo,
    signals
  };
}

module.exports = {
  evaluateDomain,
  evaluateCredibility
};
