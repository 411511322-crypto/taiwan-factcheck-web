/**
 * Frontend controller for Taiwan Fact-Check Web App.
 */

const STORAGE_AI_KEY = 'tfc_checker_ai_config_v1';
const STORAGE_HISTORY_KEY = 'tfc_checker_history_v1';

const state = {
  mode: 'url',
  loading: false
};

const els = {
  tabUrl: document.getElementById('tabUrl'),
  tabText: document.getElementById('tabText'),
  urlInputGroup: document.getElementById('urlInputGroup'),
  textInputGroup: document.getElementById('textInputGroup'),
  newsUrl: document.getElementById('newsUrl'),
  newsTitle: document.getElementById('newsTitle'),
  newsText: document.getElementById('newsText'),
  pasteUrlBtn: document.getElementById('pasteUrlBtn'),
  analyzeForm: document.getElementById('analyzeForm'),
  submitBtn: document.getElementById('submitBtn'),
  statusBox: document.getElementById('statusBox'),
  resultSection: document.getElementById('resultSection'),
  verdictCard: document.getElementById('verdictCard'),
  verdictBadge: document.getElementById('verdictBadge'),
  verdictTitle: document.getElementById('verdictTitle'),
  verdictSummary: document.getElementById('verdictSummary'),
  scoreValue: document.getElementById('scoreValue'),
  scoreMeter: document.getElementById('scoreMeter'),
  articleMeta: document.getElementById('articleMeta'),
  tfcManualLink: document.getElementById('tfcManualLink'),
  tfcQueriesUsed: document.getElementById('tfcQueriesUsed'),
  tfcMatchesList: document.getElementById('tfcMatchesList'),
  aiResultCard: document.getElementById('aiResultCard'),
  aiModelUsed: document.getElementById('aiModelUsed'),
  aiResultBody: document.getElementById('aiResultBody'),
  domainTierPill: document.getElementById('domainTierPill'),
  domainNote: document.getElementById('domainNote'),
  signalsList: document.getElementById('signalsList'),
  recentTfcList: document.getElementById('recentTfcList'),
  refreshRecentBtn: document.getElementById('refreshRecentBtn'),
  historyList: document.getElementById('historyList'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  aiProvider: document.getElementById('aiProvider'),
  aiApiKey: document.getElementById('aiApiKey'),
  aiStatusTag: document.getElementById('aiStatusTag'),
  saveAiBtn: document.getElementById('saveAiBtn'),
  clearAiBtn: document.getElementById('clearAiBtn'),
  networkBtn: document.getElementById('networkBtn'),
  networkDialog: document.getElementById('networkDialog'),
  networkDialogBody: document.getElementById('networkDialogBody'),
  closeDialogBtn: document.getElementById('closeDialogBtn')
};

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function switchMode(mode) {
  state.mode = mode;
  const isUrl = mode === 'url';
  els.tabUrl.classList.toggle('active', isUrl);
  els.tabUrl.setAttribute('aria-selected', String(isUrl));
  els.tabText.classList.toggle('active', !isUrl);
  els.tabText.setAttribute('aria-selected', String(!isUrl));
  els.urlInputGroup.classList.toggle('hidden', !isUrl);
  els.textInputGroup.classList.toggle('hidden', isUrl);
}

function getToneForVerdict(verdictCode, score) {
  if (verdictCode === 'FALSE' || verdictCode === 'HIGH_RISK' || score < 35) return 'danger';
  if (verdictCode === 'MISLEADING' || verdictCode === 'CONTEXT_NEEDED' || score < 65) return 'warning';
  if (verdictCode === 'TRUE' || verdictCode === 'LIKELY_CREDIBLE' || score >= 70) return 'success';
  return 'info';
}

function getPillClassForTfcVerdict(verdict = '') {
  if (verdict === '錯誤') return 'pill-danger';
  if (verdict === '部分錯誤' || verdict === '易生誤解' || verdict === '證據不足') return 'pill-warning';
  if (verdict === '正確') return 'pill-success';
  return 'pill-info';
}

function setStatus(type, message) {
  if (!type) {
    els.statusBox.className = 'status-box hidden';
    els.statusBox.textContent = '';
    return;
  }
  els.statusBox.className = `status-box ${type}`;
  els.statusBox.textContent = message;
}

function loadAiSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_AI_KEY) || '{}');
    if (saved.provider) els.aiProvider.value = saved.provider;
    if (saved.apiKey) els.aiApiKey.value = saved.apiKey;
  } catch {
    // Ignore invalid storage
  }
  updateAiTag();
}

function updateAiTag() {
  const hasKey = Boolean(els.aiApiKey.value.trim());
  els.aiStatusTag.textContent = hasKey ? `已設定 (${els.aiProvider.value})` : '未設定 Key';
  els.aiStatusTag.className = `pill ${hasKey ? 'pill-success' : 'pill-muted'}`;
}

function getAiPayload() {
  const apiKey = els.aiApiKey.value.trim();
  const provider = els.aiProvider.value;
  return apiKey ? { provider, apiKey } : {};
}

function renderResult(data) {
  const { article, assessment, tfc, ai } = data;
  const tone = getToneForVerdict(assessment.verdictCode, assessment.score);

  els.verdictCard.className = `card verdict-card tone-${tone}`;
  els.verdictBadge.className = `verdict-badge pill-${tone}`;
  els.verdictBadge.textContent =
    tone === 'danger' ? '高風險 / 錯誤警示' : tone === 'warning' ? '需留意 / 部分存疑' : '參考結果';

  els.verdictTitle.textContent = assessment.verdictTitle;
  els.verdictSummary.textContent = assessment.verdictSummary;
  els.scoreValue.textContent = String(assessment.score);

  const meterColors = {
    danger: '#dc2626',
    warning: '#d97706',
    success: '#15803d',
    info: '#1d4ed8'
  };
  els.scoreMeter.style.width = `${assessment.score}%`;
  els.scoreMeter.style.background = meterColors[tone];

  const metaLines = [];
  if (article.title) metaLines.push(`<div><strong>擷取標題：</strong>${escapeHtml(article.title)}</div>`);
  if (article.siteName || article.domain) {
    metaLines.push(
      `<div><strong>來源網站：</strong>${escapeHtml(article.siteName || article.domain)}${
        article.domain ? ` (${escapeHtml(article.domain)})` : ''
      }</div>`
    );
  }
  if (article.publishedAt) {
    metaLines.push(`<div><strong>發布時間：</strong>${escapeHtml(article.publishedAt.slice(0, 16))}</div>`);
  }
  if (article.snippet) {
    metaLines.push(`<div><strong>內容節錄：</strong>${escapeHtml(article.snippet)}</div>`);
  }
  els.articleMeta.innerHTML = metaLines.join('');

  // TFC Section
  els.tfcManualLink.href = tfc.manualSearchUrl || 'https://tfc-taiwan.org.tw/';
  els.tfcQueriesUsed.innerHTML = (tfc.queriesUsed || [])
    .map((q) => `<span class="query-chip">搜尋關鍵字：${escapeHtml(q)}</span>`)
    .join('');

  if (tfc.matches && tfc.matches.length > 0) {
    els.tfcMatchesList.innerHTML = tfc.matches
      .map(
        (m) => `
      <article class="tfc-item">
        <div class="tfc-item-head">
          <span class="pill ${getPillClassForTfcVerdict(m.verdict)}">${escapeHtml(m.verdict)}</span>
          <span class="helper-text">分類：${escapeHtml(m.category)} ｜ 吻合度 ${m.relevanceScore}% ｜ ${escapeHtml(m.date)}</span>
        </div>
        <h4><a href="${escapeHtml(m.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.title)} ↗</a></h4>
        <p>${escapeHtml(m.excerpt)}</p>
      </article>`
      )
      .join('');
  } else {
    const q = encodeURIComponent(article.title || '');
    els.tfcMatchesList.innerHTML = `
      <div class="tfc-empty">
        <p>目前未在台灣事實查核中心（tfc-taiwan.org.tw）自動比對到高度相關的查核報告。</p>
        <p class="helper-text">
          可能原因：這是剛發生的新聞、或 TFC 採用不同用詞。您也可以手動交叉查詢：
          <a href="https://tfc-taiwan.org.tw/?s=${q}" target="_blank" rel="noopener noreferrer">TFC 站內搜尋</a> ・
          <a href="https://cofacts.tw/search?q=${q}" target="_blank" rel="noopener noreferrer">Cofacts 真的假的</a> ・
          <a href="https://www.google.com/search?q=${encodeURIComponent(`site:mygopen.com ${article.title || ''}`)}" target="_blank" rel="noopener noreferrer">MyGoPen</a>
        </p>
      </div>`;
  }

  // AI Section
  if (ai && ai.enabled) {
    els.aiResultCard.classList.remove('hidden');
    els.aiModelUsed.textContent = `${ai.provider || 'AI'} ${ai.model || ''}`.trim();
    if (ai.error) {
      els.aiResultBody.innerHTML = `<p class="helper-text" style="color:#dc2626;">${escapeHtml(ai.error)}</p>`;
    } else if (ai.result) {
      const r = ai.result;
      const claimsHtml = (r.claims || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('');
      const tipsHtml = (r.verificationTips || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('');
      els.aiResultBody.innerHTML = `
        <p><strong>AI 判定：</strong>${escapeHtml(r.verdictLabel)}（信心度 ${Number(r.confidence) || 0}%）</p>
        <p>${escapeHtml(r.summary)}</p>
        ${claimsHtml ? `<h4>拆解核心主張</h4><ul>${claimsHtml}</ul>` : ''}
        ${r.tfcComparison ? `<h4>與 TFC 報告比對說明</h4><p>${escapeHtml(r.tfcComparison)}</p>` : ''}
        ${r.reasoning ? `<h4>判斷推理</h4><p>${escapeHtml(r.reasoning)}</p>` : ''}
        ${tipsHtml ? `<h4>建議進一步查證方向</h4><ul>${tipsHtml}</ul>` : ''}
      `;
    }
  } else {
    els.aiResultCard.classList.add('hidden');
  }

  // Heuristics Section
  const di = assessment.domainInfo;
  const tierClass =
    di.tier === 'factcheck' || di.tier === 'established'
      ? 'pill-success'
      : di.tier === 'content_farm'
      ? 'pill-danger'
      : di.tier === 'social'
      ? 'pill-warning'
      : 'pill-muted';
  els.domainTierPill.className = `pill ${tierClass}`;
  els.domainTierPill.textContent = di.label;
  els.domainNote.textContent = di.note;

  els.signalsList.innerHTML = (assessment.signals || [])
    .map((s) => `<li class="sig-${escapeHtml(s.type)}">${escapeHtml(s.text)}</li>`)
    .join('');

  els.resultSection.classList.remove('hidden');
  els.resultSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function saveToHistory(data) {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_HISTORY_KEY) || '[]');
    const entry = {
      id: Date.now(),
      title: data.article.title || data.article.url || '未命名查核',
      verdictTitle: data.assessment.verdictTitle,
      score: data.assessment.score,
      checkedAt: data.checkedAt,
      data
    };
    const next = [entry, ...list.filter((item) => item.title !== entry.title)].slice(0, 8);
    localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(next));
    renderHistory();
  } catch {
    // Ignore storage quota errors
  }
}

function renderHistory() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(STORAGE_HISTORY_KEY) || '[]');
  } catch {
    list = [];
  }

  if (!list.length) {
    els.historyList.innerHTML = '<p class="helper-text">尚無查核紀錄</p>';
    return;
  }

  els.historyList.innerHTML = '';
  for (const item of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item';
    btn.innerHTML = `
      <div class="recent-meta">
        <span>可信度 ${item.score}/100</span>
        <span>${escapeHtml((item.checkedAt || '').slice(0, 10))}</span>
      </div>
      <div class="recent-item-title">${escapeHtml(item.title)}</div>
    `;
    btn.addEventListener('click', () => renderResult(item.data));
    els.historyList.appendChild(btn);
  }
}

async function runAnalyze(payload) {
  if (state.loading) return;
  state.loading = true;
  els.submitBtn.disabled = true;
  els.submitBtn.textContent = '查核比對中...';
  setStatus('loading', '正在擷取內容並比對台灣事實查核中心（tfc-taiwan.org.tw）資料庫...');

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        ai: getAiPayload()
      })
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || '查核失敗，請稍後再試');
    }
    setStatus(null, '');
    renderResult(json.data);
    saveToHistory(json.data);
  } catch (err) {
    setStatus('error', err.message || '連線發生錯誤');
  } finally {
    state.loading = false;
    els.submitBtn.disabled = false;
    els.submitBtn.textContent = '開始查核真偽';
  }
}

async function loadRecentTfc() {
  els.recentTfcList.innerHTML = '<p class="helper-text">正在載入台灣事實查核中心最新報告...</p>';
  try {
    const res = await fetch('/api/recent?limit=6');
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || '載入失敗');

    els.recentTfcList.innerHTML = json.reports
      .map(
        (r) => `
      <div class="recent-item">
        <div class="recent-meta">
          <span class="pill ${getPillClassForTfcVerdict(r.verdict)}">${escapeHtml(r.verdict)}</span>
          <span>${escapeHtml(r.date)}</span>
        </div>
        <a class="recent-item-title" href="${escapeHtml(r.link)}" target="_blank" rel="noopener noreferrer">
          ${escapeHtml(r.title)} ↗
        </a>
        <button type="button" class="link-btn recent-test-btn" data-url="${escapeHtml(r.link)}">
          帶入此網址測試
        </button>
      </div>`
      )
      .join('');

    els.recentTfcList.querySelectorAll('.recent-test-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchMode('url');
        els.newsUrl.value = btn.dataset.url || '';
        runAnalyze({ mode: 'url', url: els.newsUrl.value });
      });
    });
  } catch (err) {
    els.recentTfcList.innerHTML = `<p class="helper-text">${escapeHtml(err.message)}</p>`;
  }
}

async function openNetworkDialog() {
  els.networkDialog.showModal();
  try {
    const res = await fetch('/api/network-info');
    const info = await res.json();

    const lanHtml = info.lanUrls?.length
      ? info.lanUrls
          .map(
            (item) => `
          <div class="code-line">
            <span>${escapeHtml(item.url)} (${escapeHtml(item.interface)})</span>
            <button type="button" class="btn-ghost btn-sm copy-btn" data-copy="${escapeHtml(item.url)}">複製</button>
          </div>`
          )
          .join('')
      : '<p class="helper-text">目前以雲端或單一主機模式運行，直接分享上方網址即可。</p>';

    els.networkDialogBody.innerHTML = `
      <p><strong>1. 目前網頁網址：</strong></p>
      <div class="code-line">
        <span>${escapeHtml(info.currentOrigin)}</span>
        <button type="button" class="btn-ghost btn-sm copy-btn" data-copy="${escapeHtml(info.currentOrigin)}">複製</button>
      </div>

      ${
        !info.isCloud
          ? `
        <p><strong>2. 同一個 Wi-Fi 下的手機 / 平板連線網址：</strong></p>
        ${lanHtml}
        <p class="helper-text">若手機無法連上，請確認 Windows 防火牆允許 Node.js 通過私人網路連接埠。</p>

        <p style="margin-top:14px;"><strong>3. 讓外網／4G 手機連線（免安裝工具的臨時公開網址）：</strong></p>
        <p class="helper-text">• <strong>方式 A（Windows 內建 SSH，推薦）</strong>：在 PowerShell 執行（若詢問連線指紋請輸入 <code>yes</code>）：</p>
        <div class="code-line">
          <span>ssh -R 80:localhost:3000 nokey@localhost.run</span>
          <button type="button" class="btn-ghost btn-sm copy-btn" data-copy="ssh -R 80:localhost:3000 nokey@localhost.run">複製</button>
        </div>
        <p class="helper-text">• <strong>方式 B（Pinggy SSH over 443）</strong>：若 22 埠受限可用這行：</p>
        <div class="code-line">
          <span>ssh -p 443 -R0:localhost:3000 a.pinggy.io</span>
          <button type="button" class="btn-ghost btn-sm copy-btn" data-copy="ssh -p 443 -R0:localhost:3000 a.pinggy.io">複製</button>
        </div>
        <p class="helper-text">• <strong>方式 C（Cloudflare Quick Tunnel）</strong>：若遇 <code>429</code> 代表目前 IP 共用額度已滿，請改用方式 A/B 或登入 Cloudflare 帳號建立 Named Tunnel。</p>
        <div class="code-line">
          <span>cloudflared tunnel --url http://localhost:3000</span>
          <button type="button" class="btn-ghost btn-sm copy-btn" data-copy="cloudflared tunnel --url http://localhost:3000">複製</button>
        </div>
        <p class="helper-text">• <strong>24 小時固定公開網址</strong>：專案已附 <code>render.yaml</code> 與 <code>vercel.json</code>，推上 GitHub 後即可免費部署至 Render 或 Vercel。</p>
      `
          : '<p>網站已部署於雲端，所有手機與電腦裝置皆可直接透過此網址連線使用。</p>'
      }
    `;

    els.networkDialogBody.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copy || '');
          btn.textContent = '已複製';
          setTimeout(() => (btn.textContent = '複製'), 1500);
        } catch {
          btn.textContent = '複製失敗';
        }
      });
    });
  } catch {
    els.networkDialogBody.innerHTML = '<p class="helper-text">無法讀取網路資訊</p>';
  }
}

// Event Bindings
els.tabUrl.addEventListener('click', () => switchMode('url'));
els.tabText.addEventListener('click', () => switchMode('text'));

els.pasteUrlBtn.addEventListener('click', async () => {
  try {
    const txt = await navigator.clipboard.readText();
    if (txt) els.newsUrl.value = txt.trim();
  } catch {
    els.newsUrl.focus();
  }
});

els.analyzeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.mode === 'url') {
    runAnalyze({ mode: 'url', url: els.newsUrl.value });
  } else {
    runAnalyze({
      mode: 'text',
      title: els.newsTitle.value,
      text: els.newsText.value
    });
  }
});

document.querySelectorAll('[data-sample]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.sample;
    if (kind === 'rumor') {
      switchMode('text');
      els.newsTitle.value = '網傳「美國屍檢發現新冠疫苗致死率74%」';
      els.newsText.value =
        '趕快轉傳！朋友傳來內部消息指出，美國屍檢研究發現新冠疫苗致死率高達74%，打強化針還會造成基因突變，為了家人健康快分享出去！';
      runAnalyze({
        mode: 'text',
        title: els.newsTitle.value,
        text: els.newsText.value
      });
    } else if (kind === 'tfc') {
      switchMode('url');
      els.newsUrl.value =
        'https://tfc-taiwan.org.tw/fact-check-reports/no-new-global-virus-outbreak-pj21-facts/';
      runAnalyze({ mode: 'url', url: els.newsUrl.value });
    }
  });
});

els.saveAiBtn.addEventListener('click', () => {
  localStorage.setItem(
    STORAGE_AI_KEY,
    JSON.stringify({
      provider: els.aiProvider.value,
      apiKey: els.aiApiKey.value.trim()
    })
  );
  updateAiTag();
});

els.clearAiBtn.addEventListener('click', () => {
  els.aiApiKey.value = '';
  localStorage.removeItem(STORAGE_AI_KEY);
  updateAiTag();
});

els.aiApiKey.addEventListener('input', updateAiTag);
els.aiProvider.addEventListener('change', updateAiTag);
els.refreshRecentBtn.addEventListener('click', loadRecentTfc);

els.clearHistoryBtn.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_HISTORY_KEY);
  renderHistory();
});

els.networkBtn.addEventListener('click', openNetworkDialog);
els.closeDialogBtn.addEventListener('click', () => els.networkDialog.close());

// Init
loadAiSettings();
renderHistory();
loadRecentTfc();
