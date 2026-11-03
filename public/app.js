import { createManualRecordInput, createRecordSaver } from './save-record.js';
import { sourceLabel, practiceStateLabel } from './record-presentation.js';
import { applyExamplePlaceholders, recordsInRange, recordsForState, statusLabels, reviewOverviewLabel, revisionHistoryLine } from './notebook-view.js';

const $ = selector => document.querySelector(selector);
let records = [];
let attempts = [];
let reviewOverview = null;
let reviewProgress = null;
let kind = 'all';
let range = '7';
let page = 'home';
let selectedState = 'due';
let token = sessionStorage.getItem('kuaishuo-token') || '';
const labels = { chunk: '搭配与短语', pattern: '句型与固定表达', word: '陌生词' };
const titles = { library: '已积累词块', add: '手动添加词块', study: '词块学习情况', state: '学习状态' };

async function getJson(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) $('#access').hidden = false;
    throw new Error(response.status === 401 ? '访问令牌无效，请重新输入。' : data.error || '请求失败');
  }
  return data;
}
function text(parent, tag, content, className) {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  parent.append(node);
  return node;
}
function appendRevisionHistory(parent, recordId) {
  const details = text(parent, 'details', '');
  text(details, 'summary', '修改历史');
  const content = text(details, 'div', '');
  details.addEventListener('toggle', async () => {
    if (!details.open || details.dataset.loaded) return;
    try {
      const history = await getJson(`/api/records/${encodeURIComponent(recordId)}/revisions`);
      content.replaceChildren();
      if (!history.length) text(content, 'p', '暂无修改历史。');
      for (const revision of history) text(content, 'p', revisionHistoryLine(revision));
      details.dataset.loaded = 'true';
    } catch (error) { content.textContent = `读取失败：${error.message}`; }
  });
}
function showPage(next) {
  page = next;
  $('#home').hidden = next !== 'home';
  $('#inner').hidden = next === 'home';
  for (const name of Object.keys(titles)) $(`#${name}`).hidden = name !== next;
  if (next !== 'home') {
    $('#page-title').textContent = next === 'state' ? `${statusLabels[selectedState]}词块` : titles[next];
    $('#head-cat').className = `head-cat ${next === 'add' ? 'cat-pen' : next === 'study' || next === 'state' ? 'cat-list' : 'cat-book'}`;
    $('#back').setAttribute('aria-label', next === 'state' ? '返回词块学习情况' : '返回首页');
  }
  if (next === 'library') renderLibrary();
  if (next === 'study') renderStudy();
  if (next === 'state') renderState();
  const hash = next === 'home' ? '' : next === 'state' ? `state-${selectedState}` : next;
  if (location.hash.slice(1) !== hash) location.hash = hash;
  window.scrollTo(0, 0);
}
function renderLibrary() {
  const list = $('#items');
  list.replaceChildren();
  const query = $('#search').value.trim().toLocaleLowerCase();
  const filtered = records.filter(record => (kind === 'all' || record.kind === kind) &&
    `${record.expression} ${record.meaning} ${record.example}`.toLocaleLowerCase().includes(query));
  if (!filtered.length) return text(list, 'p', records.length ? '没有找到匹配的表达。' : '这里还没有记录。', 'empty');
  for (const record of filtered) {
    const card = text(list, 'article', '', 'record');
    text(card, 'h2', record.expression);
    text(card, 'p', record.meaning);
    text(card, 'p', record.example, 'example');
    const meta = text(card, 'div', '', 'meta');
    text(meta, 'span', labels[record.kind] || '其他表达', 'badge');
    text(meta, 'span', sourceLabel(record.source), 'badge');
    if (record.pronunciationTarget) text(meta, 'span', '有发音点', 'badge');
    const detail = text(card, 'details', '');
    text(detail, 'summary', '查看用法与复习信息');
    text(detail, 'p', `用法：${record.usageRule}`);
    text(detail, 'p', `单独复现：${practiceStateLabel(record.lastRecallOutcome, record.recallDueAt)}`);
    text(detail, 'p', `对话运用：${practiceStateLabel(record.lastConversationOutcome, record.conversationDueAt)}`);
    if (record.pronunciationTarget) text(detail, 'p', `发音点：${record.pronunciationTarget}`);
    text(detail, 'p', `收录于 ${new Date(record.createdAt).toLocaleDateString('zh-CN')}`);
    appendRevisionHistory(card, record.id);
  }
}
function renderStudy() {
  const now = new Date();
  const scoped = recordsInRange(records, attempts, range, now);
  $('#range-note').textContent = range === 'all' ? '显示全部已收录表达与练习记录。' : `显示近 ${range} 天收录或练习过的表达，以及同期练习记录。`;
  $('#review-overview').textContent = reviewOverview ? reviewOverviewLabel(reviewOverview, reviewProgress) : '';
  const counts = $('#state-counts');
  counts.replaceChildren();
  counts.classList.remove('refreshing');
  void counts.offsetWidth;
  counts.classList.add('refreshing');
  for (const [state, label] of Object.entries(statusLabels)) {
    const item = text(counts, 'button', '', 'state-card');
    item.type = 'button';
    item.dataset.state = state;
    item.setAttribute('aria-label', `查看${label}的${recordsForState(scoped, state, now).length}个表达`);
    text(item, 'span', label);
    text(item, 'strong', recordsForState(scoped, state, now).length.toString());
    text(item, 'span', '查看 →', 'state-arrow');
  }
  const history = $('#history');
  history.replaceChildren();
  const limit = range === 'all' ? -Infinity : Date.now() - Number(range) * 86400000;
  const recent = attempts.filter(attempt => new Date(attempt.attemptedAt).getTime() >= limit);
  if (!recent.length) return text(history, 'p', '这个时间范围内还没有练习记录。已收录的表达仍可在「已积累词块」查看。', 'empty');
  const dimensionLabels = { recall: '单独复现', conversation: '对话运用', pronunciation: '发音' };
  const outcomeLabels = { missed: '未掌握', prompted: '提示后完成', independent: '独立完成', flexible: '灵活运用', unassessed: '无法判断' };
  for (const attempt of recent.slice(0, 30)) {
    const row = text(history, 'div', '', 'history-row');
    text(row, 'span', new Date(attempt.attemptedAt).toLocaleDateString('zh-CN'));
    text(row, 'span', attempt.expression);
    text(row, 'span', `${dimensionLabels[attempt.dimension] || attempt.dimension} · ${outcomeLabels[attempt.outcome] || attempt.outcome}`);
  }
}
function renderState() {
  const scoped = recordsInRange(records, attempts, range);
  const matches = recordsForState(scoped, selectedState);
  $('#state-heading').textContent = `${statusLabels[selectedState]} · ${matches.length} 个`;
  $('#state-explanation').textContent = range === 'all' ? '全部已收录表达' : `近 ${range} 天收录或练习过的表达`;
  const list = $('#state-items');
  list.replaceChildren();
  if (!matches.length) return text(list, 'p', '这个时间范围内暂无对应表达。', 'empty');
  for (const record of matches) {
    const card = text(list, 'article', '', 'record');
    text(card, 'h3', record.expression);
    text(card, 'p', record.meaning);
    text(card, 'p', record.example, 'example');
    text(card, 'span', labels[record.kind] || '其他表达', 'badge');
    const detail = text(card, 'details', '');
    text(detail, 'summary', '查看用法与练习信息');
    text(detail, 'p', `用法：${record.usageRule || '暂无'}`);
    text(detail, 'p', `单独复现：${practiceStateLabel(record.lastRecallOutcome, record.recallDueAt)}`);
    text(detail, 'p', `对话运用：${practiceStateLabel(record.lastConversationOutcome, record.conversationDueAt)}`);
    if (record.pronunciationTarget) text(detail, 'p', `发音点：${record.pronunciationTarget}`);
    appendRevisionHistory(card, record.id);
  }
}
async function refresh() {
  try {
    const [all, history, overview] = await Promise.all([
      getJson('/api/records'), getJson('/api/attempts'), getJson('/api/review/overview')
    ]);
    records = all;
    attempts = history;
    reviewOverview = overview;
    reviewProgress = overview.unfinishedRound
      ? await getJson(`/api/review/rounds/${encodeURIComponent(overview.unfinishedRound.roundId)}/progress`)
      : null;
    $('#status').textContent = '';
    renderLibrary();
    renderStudy();
    if (page === 'state') renderState();
    return true;
  } catch (error) {
    $('#status').textContent = `读取失败：${error.message}`;
    return false;
  }
}
document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.page)));
$('#back').addEventListener('click', () => showPage(page === 'state' ? 'study' : 'home'));
$('#state-counts').addEventListener('click', event => {
  const button = event.target.closest('[data-state]');
  if (!button) return;
  selectedState = button.dataset.state;
  showPage('state');
});
$('#search').addEventListener('input', renderLibrary);
document.querySelectorAll('[data-kind]').forEach(button => button.addEventListener('click', () => {
  kind = button.dataset.kind;
  document.querySelectorAll('[data-kind]').forEach(item => item.classList.toggle('selected', item === button));
  renderLibrary();
}));
document.querySelectorAll('[data-add-kind]').forEach(button => button.addEventListener('click', () => {
  $('#record-form').elements.kind.value = button.dataset.addKind;
  document.querySelectorAll('[data-add-kind]').forEach(item => item.classList.toggle('selected', item === button));
  applyExamplePlaceholders($('#record-form').elements, button.dataset.addKind);
}));
document.querySelectorAll('[data-range]').forEach(button => button.addEventListener('click', () => {
  range = button.dataset.range;
  document.querySelectorAll('[data-range]').forEach(item => item.classList.toggle('selected', item === button));
  renderStudy();
}));
$('#access-form').addEventListener('submit', async event => {
  event.preventDefault();
  token = $('#access-token').value.trim();
  if (await refresh()) {
    sessionStorage.setItem('kuaishuo-token', token);
    $('#access').hidden = true;
    $('#access-error').textContent = '';
  } else $('#access-error').textContent = '连接失败，请检查令牌后重试。';
});
const saver = createRecordSaver({
  createKey: () => crypto.randomUUID(),
  post: (input, key) => getJson('/api/records', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(input) }),
  refresh,
  setStatus: message => { $('#status').textContent = message; }
});
$('#record-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const input = createManualRecordInput(Object.fromEntries(new FormData(form)));
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  try { if (await saver.save(input)) { form.reset(); form.elements.kind.value = input.kind; showPage('library'); } }
  finally { button.disabled = false; }
});
function routeFromHash() {
  const hash = location.hash.slice(1);
  if (hash.startsWith('state-') && statusLabels[hash.slice(6)]) {
    selectedState = hash.slice(6);
    showPage('state');
  } else showPage(titles[hash] && hash !== 'state' ? hash : 'home');
}
window.addEventListener('hashchange', routeFromHash);
applyExamplePlaceholders($('#record-form').elements, 'chunk');
routeFromHash();
refresh();

import { mountHomeMotion } from './home-motion.js';
mountHomeMotion();
