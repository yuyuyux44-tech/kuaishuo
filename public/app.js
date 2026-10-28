import { createManualRecordInput, createRecordSaver } from './save-record.js';
import { practiceStateLabel, sourceLabel } from './record-presentation.js';

const items = document.querySelector('#items');
const status = document.querySelector('#status');
let view = 'today';

async function getJson(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求失败');
  return data;
}

function addText(parent, tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function showRecord(record) {
  const card = document.createElement('article');
  card.className = 'card';
  addText(card, 'h2', record.expression);
  addText(card, 'span', record.kind === 'pattern' ? '表达模板' : record.kind === 'word' ? '单词' : '词块', 'badge');
  addText(card, 'span', sourceLabel(record.source), 'badge');
  if (record.pronunciationTarget) addText(card, 'span', '有发音练习点', 'badge');
  addText(card, 'p', record.meaning);
  const detail = document.createElement('details');
  addText(detail, 'summary', '查看用法与练习');
  addText(detail, 'p', `用法：${record.usageRule}`);
  addText(detail, 'p', `例句：${record.example}`);
  addText(detail, 'p', `单独复现：${practiceStateLabel(record.lastRecallOutcome, record.recallDueAt)}`, 'meta');
  addText(detail, 'p', `对话运用：${practiceStateLabel(record.lastConversationOutcome, record.conversationDueAt)}`, 'meta');
  if (record.pronunciationTarget) {
    addText(detail, 'p', `发音练习：${record.pronunciationTarget}`);
    addText(detail, 'p', `发音状态：${practiceStateLabel(record.lastPronunciationOutcome, record.pronunciationDueAt)}`, 'meta');
  }
  card.append(detail);
  items.append(card);
}

async function refresh() {
  status.textContent = '';
  items.replaceChildren();
  try {
    let records = view === 'due' ? await getJson('/api/due?limit=20') : await getJson('/api/records');
    if (view === 'today') {
      const today = new Date().toLocaleDateString('en-CA');
      records = records.filter(record => new Date(record.createdAt).toLocaleDateString('en-CA') === today);
    }
    if (!records.length) addText(items, 'p', view === 'due' ? '目前没有待复习内容。' : '这里还没有记录。');
    else records.forEach(showRecord);
    return true;
  } catch (error) {
    status.textContent = `读取失败：${error.message}`;
    return false;
  }
}

document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
  view = button.dataset.view;
  document.querySelectorAll('[data-view]').forEach(item => item.classList.toggle('active', item === button));
  refresh();
}));

const saver = createRecordSaver({
  createKey: () => crypto.randomUUID(),
  post: (input, key) => getJson('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify(input)
  }),
  refresh,
  setStatus: text => { status.textContent = text; }
});

document.querySelector('#record-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const input = createManualRecordInput(Object.fromEntries(new FormData(form)));
  if (await saver.save(input)) form.reset();
});

refresh();

