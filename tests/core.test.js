const test = require('node:test');
const assert = require('node:assert/strict');

const { cleanHeadline, buildSearchQueries, scoreReportRelevance } = require('../lib/keywords');
const { validateExternalUrl, parseArticleHtml } = require('../lib/scraper');
const { evaluateCredibility } = require('../lib/heuristics');

test('cleanHeadline strips media prefixes and site suffixes', () => {
  const cleaned = cleanHeadline('快訊／疫苗最新研究曝光！專家這樣說 | 聯合新聞網');
  assert.equal(cleaned, '疫苗最新研究曝光！專家這樣說');
});

test('buildSearchQueries extracts salient queries including quoted claims and codes', () => {
  const queries = buildSearchQueries(
    '網傳「美國屍檢發現新冠疫苗致死率74%」',
    '近期社群流傳打加強針mRNA造成異常。'
  );
  assert.ok(queries.length >= 1);
  assert.ok(queries.some((q) => q.includes('74%') || q.includes('新冠疫苗') || q.includes('美國屍檢')));
});

test('scoreReportRelevance scores matching TFC report high and unrelated low', () => {
  const news = {
    title: '網傳「美國屍檢發現新冠疫苗致死率74%」',
    text: '社群流傳美國屍檢發現新冠疫苗致死率74%，引發討論。'
  };
  const matchingReport = {
    title: '網傳「美國屍檢發現新冠疫苗致死率74%」是具誤導性的錯誤訊息',
    excerpt: '目前國內流感及新冠疫情處於流行期，網傳美國屍檢發現新冠疫苗致死率74%為錯誤解讀。'
  };
  const unrelatedReport = {
    title: '台北車站黑白格大廳可席地而坐，但禁止躺臥',
    excerpt: '網傳北車大廳全面禁止旅客坐下休息，實為部分錯誤。'
  };

  assert.ok(scoreReportRelevance(news, matchingReport) >= 45);
  assert.ok(scoreReportRelevance(news, unrelatedReport) < 20);
});

test('validateExternalUrl blocks localhost and private IPs', async () => {
  await assert.rejects(() => validateExternalUrl('http://localhost:3000/test'));
  await assert.rejects(() => validateExternalUrl('http://127.0.0.1/admin'));
  await assert.rejects(() => validateExternalUrl('http://192.168.1.10/'));
  await assert.rejects(() => validateExternalUrl('ftp://example.com/file'));
});

test('parseArticleHtml extracts og metadata and paragraphs', () => {
  const html = `
    <html>
      <head>
        <meta property="og:title" content="疾管署澄清網傳疫情謠言 | 中央社 CNA" />
        <meta property="og:site_name" content="中央社" />
        <meta property="article:published_time" content="2026-12-10T10:00:00+08:00" />
        <meta name="author" content="王小明" />
      </head>
      <body>
        <article>
          <p>衛生福利部疾病管制署今天發布新聞稿表示，近期網路流傳的疫情消息並不屬實。</p>
          <p>疾管署呼籲民眾切勿輕信或轉傳未經證實的訊息，以免觸法。</p>
        </article>
      </body>
    </html>
  `;
  const parsed = parseArticleHtml(html, 'https://www.cna.com.tw/news/ahel/202612100001.aspx');
  assert.equal(parsed.domain, 'cna.com.tw');
  assert.equal(parsed.title, '疾管署澄清網傳疫情謠言');
  assert.equal(parsed.author, '王小明');
  assert.ok(parsed.body.includes('疾病管制署'));
});

test('evaluateCredibility lowers score on TFC 錯誤 verdict', () => {
  const res = evaluateCredibility(
    {
      mode: 'text',
      title: '趕快轉傳！疫苗致死率74%',
      text: '朋友傳來內部消息，趕快轉傳！！'
    },
    {
      bestMatch: {
        verdict: '錯誤',
        relevanceScore: 80
      },
      matches: []
    }
  );
  assert.equal(res.verdictCode, 'FALSE');
  assert.ok(res.score <= 20);
});
