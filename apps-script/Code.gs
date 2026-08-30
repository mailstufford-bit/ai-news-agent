const SHEETS = { NEWS: 'News', ANALYSIS: 'Analysis', METRICS: 'Metrics', LOG: 'RunLog' };
const SOURCES = [
  ['Google AI', 'https://blog.google/technology/ai/rss/'],
  ['OpenAI', 'https://openai.com/news/rss.xml'],
  ['DeepMind', 'https://deepmind.google/blog/rss.xml'],
  ['MIT Technology Review AI', 'https://www.technologyreview.com/topic/artificial-intelligence/feed/'],
  ['TechCrunch AI', 'https://techcrunch.com/category/artificial-intelligence/feed/'],
  ['VentureBeat AI', 'https://venturebeat.com/category/ai/feed/'],
  ['Hugging Face', 'https://huggingface.co/blog/feed.xml']
];

function setup() {
  const ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SHEETS.NEWS, ['Collected At', 'Published At', 'Source', 'Title', 'URL', 'Description']);
  ensureSheet_(ss, SHEETS.ANALYSIS, ['Run At', 'Summary', 'Direction', 'Confidence', 'Risks', 'Watch Next', 'Raw JSON']);
  ensureSheet_(ss, SHEETS.METRICS, ['Run At', 'Theme', 'Score', 'Evidence']);
  ensureSheet_(ss, SHEETS.LOG, ['Time', 'Stage', 'Status', 'Details']);
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  [8, 14, 20].forEach(hour => ScriptApp.newTrigger('runAgent').timeBased().atHour(hour).everyDays(1).create());
}

function runAgent() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  const ss = SpreadsheetApp.getActive();
  try {
    ensureSheet_(ss, SHEETS.ANALYSIS, ['Run At', 'Summary', 'Direction', 'Confidence', 'Risks', 'Watch Next', 'Raw JSON']);
    logRun_(ss, 'START', 'OK', 'Запуск агента');
    const fresh = collectNews_(ss);
    logRun_(ss, 'COLLECT', 'OK', 'Нових матеріалів: ' + fresh.length);
    if (!fresh.length) return logRun_(ss, 'FINISH', 'SKIP', 'Нових новин немає');
    const history = readHistory_(ss, 20);
    logRun_(ss, 'HISTORY', 'OK', 'Попередніх випусків: ' + history.length);
    const analysis = analyze_(fresh, history);
    logRun_(ss, 'ANALYZE', 'OK', 'DeepSeek повернув валідний аналіз');
    writeAnalysis_(ss, analysis);
    logRun_(ss, 'WRITE', 'OK', 'Аналіз записано');
    sendReport_(analysis, fresh);
    logRun_(ss, 'EMAIL', 'OK', 'Звіт надіслано');
    logRun_(ss, 'FINISH', 'OK', 'Pipeline завершено');
  } catch (err) {
    logRun_(ss, 'ERROR', 'FAIL', String(err));
    throw err;
  } finally { lock.releaseLock(); }
}

function collectNews_(ss) {
  const sheet = ss.getSheetByName(SHEETS.NEWS);
  const known = new Set(sheet.getLastRow() > 1 ? sheet.getRange(2, 5, sheet.getLastRow() - 1, 1).getValues().flat() : []);
  const output = [];
  SOURCES.forEach(([source, url]) => {
    try {
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (response.getResponseCode() >= 300) throw new Error('HTTP ' + response.getResponseCode());
      const xml = response.getContentText();
      const doc = XmlService.parse(xml);
      const root = doc.getRootElement();
      const nodes = root.getName() === 'feed' ? root.getChildren('entry', root.getNamespace()) : root.getChild('channel').getChildren('item');
      nodes.slice(0, 12).forEach(node => {
        const title = text_(node, ['title']);
        const link = root.getName() === 'feed' ? (node.getChild('link', root.getNamespace()) || {}).getAttribute?.('href')?.getValue?.() : text_(node, ['link']);
        const description = text_(node, ['description', 'summary', 'content']).replace(/<[^>]+>/g, '').slice(0, 1800);
        const published = text_(node, ['pubDate', 'published', 'updated']);
        if (link && title && !known.has(link)) { known.add(link); output.push({ source, title, url: link, description, published }); }
      });
    } catch (err) { console.warn('RSS failed: ' + source + ': ' + err); }
  });
  if (output.length) ss.getSheetByName(SHEETS.NEWS).getRange(sheet.getLastRow() + 1, 1, output.length, 6).setValues(output.map(n => [new Date(), n.published, n.source, n.title, n.url, n.description]));
  return output;
}

function analyze_(fresh, history) {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('DEEPSEEK_API_KEY');
  if (!key) throw new Error('DEEPSEEK_API_KEY is not configured');
  const prompt = 'НОВІ МАТЕРІАЛИ:\n' + JSON.stringify(fresh) + '\n\nІСТОРІЯ ПОПЕРЕДНІХ ВИПУСКІВ (використай її для порівняння тем, повторюваних сигналів і зміни прогнозу):\n' + JSON.stringify(history);
  const endpoint = (props.getProperty('DEEPSEEK_BASE_URL') || 'https://openrouter.ai/api/v1').replace(/\/$/, '') + '/chat/completions';
  const response = UrlFetchApp.fetch(endpoint, { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + key, 'HTTP-Referer': SpreadsheetApp.getActive().getUrl(), 'X-Title': 'AI News Intelligence Agent' }, payload: JSON.stringify({ model: props.getProperty('DEEPSEEK_MODEL') || 'deepseek/deepseek-v4-flash', temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: ANALYSIS_PROMPT_ }, { role: 'user', content: prompt }] }), muteHttpExceptions: true });
  if (response.getResponseCode() >= 300) throw new Error('DeepSeek API error: ' + response.getContentText());
  const body = JSON.parse(response.getContentText());
  const content = body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content;
  if (!content) throw new Error('DeepSeek returned no message content: ' + response.getContentText());
  return parseModelJson_(content);
}

function writeAnalysis_(ss, a) {
  const now = new Date(), analysis = ss.getSheetByName(SHEETS.ANALYSIS), metrics = ss.getSheetByName(SHEETS.METRICS);
  analysis.appendRow([now, a.executive_summary, a.direction, a.confidence, (a.risks || []).join('\n'), (a.watch_next || []).join('\n'), JSON.stringify(a)]);
  (a.themes || []).forEach(t => metrics.appendRow([now, t.name, t.score, t.evidence]));
  try {
    const data = metrics.getDataRange();
    const charts = metrics.getCharts(); charts.forEach(c => metrics.removeChart(c));
    if (data.getNumRows() > 1) metrics.insertChart(metrics.newChart().setChartType(Charts.ChartType.LINE).addRange(metrics.getRange(1, 1, data.getNumRows(), 3)).setPosition(2, 6, 0, 0).setOption('title', 'Динаміка тем ШІ').setOption('legend', { position: 'bottom' }).build());
  } catch (err) { console.warn('Chart failed, analysis was saved: ' + err); }
}

function sendReport_(a, fresh) {
  const email = PropertiesService.getScriptProperties().getProperty('RECIPIENT_EMAIL');
  if (!email) throw new Error('RECIPIENT_EMAIL is not configured');
  const rows = (a.items || fresh.slice(0, 10)).map(i => '<tr><td><a href="' + escape_(i.url) + '">' + escape_(i.title) + '</a><br><small>' + escape_(i.source) + '</small></td><td>' + escape_(i.summary || i.description || '') + '</td><td>' + (i.importance || '-') + '</td></tr>').join('');
  const html = '<h1>AI News Intelligence</h1><p><b>Короткий огляд:</b> ' + escape_(a.executive_summary) + '</p><p><b>Висновок:</b> ' + escape_(a.direction) + '</p><p>Впевненість: <b>' + a.confidence + '/100</b></p><h2>Ключові новини</h2><table border="1" cellpadding="6" cellspacing="0"><tr><th>Новина</th><th>Суть</th><th>Важливість</th></tr>' + rows + '</table><h2>Ризики</h2><p>' + escape_((a.risks || []).join(' • ')) + '</p><h2>Відстежувати далі</h2><p>' + escape_((a.watch_next || []).join(' • ')) + '</p><p><a href="' + SpreadsheetApp.getActive().getUrl() + '">Відкрити таблицю з метриками та графіком</a></p>';
  MailApp.sendEmail({ to: email, subject: 'AI News Intelligence: ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'), htmlBody: html, body: a.executive_summary + '\n\n' + a.direction });
}

function readHistory_(ss, limit) { const s = ss.getSheetByName(SHEETS.ANALYSIS); if (s.getLastRow() < 2) return []; return s.getRange(Math.max(2, s.getLastRow() - limit + 1), 1, Math.min(limit, s.getLastRow() - 1), 3).getValues(); }
function ensureSheet_(ss, name, headers) { const s = ss.getSheetByName(name) || ss.insertSheet(name); if (s.getLastRow() === 0) s.appendRow(headers); }
function logRun_(ss, stage, status, details) { const sheet = ss.getSheetByName(SHEETS.LOG) || ss.insertSheet(SHEETS.LOG); if (sheet.getLastRow() === 0) sheet.appendRow(['Time', 'Stage', 'Status', 'Details']); sheet.appendRow([new Date(), stage, status, details]); }
function parseModelJson_(content) { const cleaned = String(content).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim(); try { return JSON.parse(cleaned); } catch (err) { throw new Error('DeepSeek returned invalid JSON: ' + cleaned.slice(0, 500)); } }
function text_(node, names) { for (const name of names) { const child = node.getChild(name); if (child) return child.getText(); } return ''; }
function escape_(v) { return String(v || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const ANALYSIS_PROMPT_ = 'Ти є старшим аналітиком ринку штучного інтелекту. Працюй українською, відділяй факти від прогнозів і не вигадуй деталей. Проаналізуй нові матеріали у контексті історії попередніх випусків. Поверни лише JSON з полями executive_summary, direction, confidence, themes (name, score, evidence), items (title, source, url, importance, summary, implications, trend), risks, watch_next. Усі оцінки від 0 до 100.';
