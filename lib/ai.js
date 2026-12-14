/**
 * Optional AI Deep Fact-Check Analyzer (supports Google Gemini and OpenAI).
 * Uses user-provided API key (from request) or server environment fallback.
 * Never logs or persists user API keys.
 */

function buildFactCheckPrompt(article, tfcResult) {
  const tfcSummary = tfcResult.matches?.length
    ? tfcResult.matches
        .map(
          (m, idx) =>
            `${idx + 1}. [${m.verdict}] ${m.title} (${m.date}, 相關度 ${m.relevanceScore}%)\n   摘要：${m.excerpt}\n   連結：${m.link}`
        )
        .join('\n')
    : '（台灣事實查核中心目前未搜尋到直接相關報告）';

  return `你是一位專業、客觀的台灣新聞事實查核分析員。請根據以下新聞內容與台灣事實查核中心（TFC）的比對結果，用繁體中文回傳嚴格合法的 JSON（不要包含 Markdown code fence）。

【待查核內容】
來源網域：${article.domain || '純文字輸入'}
標題：${article.title || '（無標題）'}
發布時間：${article.publishedAt || '未知'}
內文節錄：
${(article.body || article.text || '').slice(0, 2600)}

【台灣事實查核中心 (tfc-taiwan.org.tw) 搜尋比對結果】
${tfcSummary}

請輸出以下 JSON 結構：
{
  "verdictLabel": "可信度高" | "存疑・需進一步查證" | "部分錯誤或誤導" | "高度疑似假新聞" | "證據不足",
  "confidence": 0 到 100 的整數,
  "summary": "一句話總結這則訊息的核心內容與查核結論",
  "claims": ["拆解出的核心主張1", "拆解出的核心主張2"],
  "tfcComparison": "說明此則內容與上述 TFC 報告是否相符、被闢謠或無關",
  "reasoning": "客觀列出判斷依據（來源、時間、邏輯漏洞、查證關鍵字）",
  "verificationTips": ["建議使用者可進一步查證的官方單位或關鍵字1", "建議2"]
}`;
}

function parseJsonResponse(rawText) {
  const cleaned = String(rawText)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function callGemini(prompt, apiKey) {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API 呼叫失敗 (${res.status})：${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini API 未回傳有效內容');
  return { provider: 'gemini', model, result: parseJsonResponse(text) };
}

async function callOpenAI(prompt, apiKey) {
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are an objective Taiwanese fact-checking analyst. Output valid JSON only.' },
        { role: 'user', content: prompt }
      ]
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI API 呼叫失敗 (${res.status})：${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI API 未回傳有效內容');
  return { provider: 'openai', model, result: parseJsonResponse(text) };
}

/**
 * Run optional AI analysis if a provider key is supplied or configured in env.
 * @param {object} article
 * @param {object} tfcResult
 * @param {{ provider?: string, apiKey?: string }} aiConfig
 */
async function runOptionalAiAnalysis(article, tfcResult, aiConfig = {}) {
  const requestedProvider = (aiConfig.provider || '').toLowerCase();
  const userKey = (aiConfig.apiKey || '').trim();

  let provider = requestedProvider;
  let apiKey = userKey;

  if (!apiKey) {
    if (provider === 'openai' && process.env.OPENAI_API_KEY) {
      apiKey = process.env.OPENAI_API_KEY;
    } else if ((!provider || provider === 'gemini') && process.env.GEMINI_API_KEY) {
      provider = 'gemini';
      apiKey = process.env.GEMINI_API_KEY;
    } else if (process.env.OPENAI_API_KEY) {
      provider = 'openai';
      apiKey = process.env.OPENAI_API_KEY;
    }
  }

  if (!apiKey) {
    return { enabled: false };
  }

  const prompt = buildFactCheckPrompt(article, tfcResult);
  try {
    const data =
      provider === 'openai'
        ? await callOpenAI(prompt, apiKey)
        : await callGemini(prompt, apiKey);
    return { enabled: true, ...data };
  } catch (err) {
    return {
      enabled: true,
      provider: provider || 'gemini',
      error: err.message
    };
  }
}

module.exports = {
  runOptionalAiAnalysis
};
