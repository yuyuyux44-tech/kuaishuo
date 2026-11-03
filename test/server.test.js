import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { openStore } from '../src/learning-records.js';
import { createRequestHandler, readJson } from '../src/server.js';

function createInProcessRequest(handler) {
  return (path, options = {}) => new Promise((resolve, reject) => {
    const req = Readable.from(options.body ? [Buffer.from(options.body)] : []);
    req.method = options.method ?? 'GET';
    req.url = path;
    req.headers = Object.fromEntries(
      Object.entries(options.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value])
    );
    let status = 200;
    const chunks = [];
    const res = {
      writeHead(code) { status = code; },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ status, json: async () => JSON.parse(body), text: async () => body });
      }
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

async function withServer(run) {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-coach-api-'));
  const store = openStore(join(dir, 'records.sqlite'));
  const request = createInProcessRequest(createRequestHandler(store));
  try { await run(request); }
  finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const record = {
  kind: 'pattern', expression: 'want to + verb', meaning: '想要做某事',
  usageRule: 'to 后接动词原形', example: 'I want to go home.',
  pronunciationTarget: 'want to → wanna', source: 'manual'
};

test('API associates a saved expression with a learning session', () => withServer(async request => {
  const started = await request('/api/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'start-1' },
    body: JSON.stringify({ at: '2026-11-03T08:00:00.000Z' })
  });
  assert.equal(started.status, 201);
  const session = await started.json();
  const saved = await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'session-record' },
    body: JSON.stringify({ ...record, sessionId: session.id, topic: 'morning routine',
      originalContext: 'I wanted to explain my morning plans.' })
  });
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).sessionId, session.id);
  const ended = await request(`/api/sessions/${session.id}/end`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ at: '2026-11-03T08:30:00.000Z' })
  });
  assert.equal((await ended.json()).endedAt, '2026-11-03T08:30:00.000Z');
}));

test('API creates a persisted review round and reads its actual items', () => withServer(async request => {
  const saved = await (await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'api-review-record' },
    body: JSON.stringify(record)
  })).json();
  const overview = await request('/api/review/overview?at=2026-11-03T10%3A00%3A00.000Z');
  assert.equal((await overview.json()).historicalDueCount, 1);
  const started = await request('/api/review/rounds', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'api-round' },
    body: JSON.stringify({ mode: 'full', at: '2026-11-03T10:00:00.000Z' })
  });
  assert.equal(started.status, 201);
  const round = await started.json();
  const page = await request(`/api/review/rounds/${round.roundId}?cursor=0&limit=5&at=2026-11-03T10%3A01%3A00.000Z`);
  assert.equal((await page.json()).items[0].recordId, saved.id);
}));

test('API accepts a review answer and reports the persisted result', () => withServer(async request => {
  await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'answer-record' },
    body: JSON.stringify(record)
  });
  const round = await (await request('/api/review/rounds', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'answer-round' },
    body: JSON.stringify({ mode: 'full', at: '2026-11-03T10:00:00.000Z' })
  })).json();
  const answer = await request(`/api/review/rounds/${round.roundId}/answers`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'answer-once' },
    body: JSON.stringify({ itemId: round.items[0].id, outcome: 'independent',
      spokenExpression: 'I want to go home.', at: '2026-11-03T10:01:00.000Z' })
  });
  assert.equal(answer.status, 200);
  assert.equal((await answer.json()).passed, 1);
  const progress = await request(`/api/review/rounds/${round.roundId}/progress`);
  assert.equal((await progress.json()).remaining, 0);
}));

test('API proposes and confirms an in-place correction with visible history', () => withServer(async request => {
  const saved = await (await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'revision-record' },
    body: JSON.stringify(record)
  })).json();
  const revision = { expression: 'want to do something', reason: 'More reusable expression' };
  const proposal = await request(`/api/records/${saved.id}/revision-proposal`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(revision)
  });
  assert.equal((await proposal.json()).after.expression, revision.expression);
  const refused = await request(`/api/records/${saved.id}/revisions`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'revision-1' },
    body: JSON.stringify(revision)
  });
  assert.equal(refused.status, 400);
  const confirmed = await request(`/api/records/${saved.id}/revisions`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'revision-1' },
    body: JSON.stringify({ ...revision, confirmed: true })
  });
  assert.equal((await confirmed.json()).id, saved.id);
  const history = await (await request(`/api/records/${saved.id}/revisions`)).json();
  assert.equal(history[0].before.expression, saved.expression);
}));

test('API saves one record and lists it for the notebook', () => withServer(async request => {
  const saved = await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'once-1' },
    body: JSON.stringify(record)
  });
  assert.equal(saved.status, 201);
  const body = await saved.json();
  assert.equal(body.expression, record.expression);
  const list = await (await request('/api/records')).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, body.id);
}));

test('repeating a save request keeps one record', () => withServer(async request => {
  const send = () => request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'once-1' },
    body: JSON.stringify(record)
  });
  const first = await (await send()).json();
  const second = await (await send()).json();
  assert.equal(first.id, second.id);
  assert.equal((await (await request('/api/records')).json()).length, 1);
}));

test('invalid input does not create a record', () => withServer(async request => {
  const response = await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'bad-1' },
    body: JSON.stringify({ ...record, expression: '' })
  });
  assert.equal(response.status, 400);
  assert.equal((await (await request('/api/records')).json()).length, 0);
}));

test('API rejects an invalid source without creating a record', () => withServer(async request => {
  const response = await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'bad-source' },
    body: JSON.stringify({ ...record, source: 'automatic' })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /source/i);
  assert.equal((await (await request('/api/records')).json()).length, 0);
}));

test('API records recall without changing conversation', () => withServer(async request => {
  const saved = await (await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'recall-record' },
    body: JSON.stringify(record)
  })).json();
  const response = await request('/api/attempts', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: saved.id, dimension: 'recall', outcome: 'independent', at: '2026-10-28T10:00:00.000Z' })
  });
  assert.equal(response.status, 200);
  const updated = await response.json();
  assert.equal(updated.lastRecallOutcome, 'independent');
  assert.equal(updated.recallDueAt, '2026-11-04T10:00:00.000Z');
  assert.equal(updated.lastConversationOutcome, null);
  assert.equal(updated.conversationDueAt, null);
}));

test('API records conversation independently', () => withServer(async request => {
  const saved = await (await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'conversation-record' },
    body: JSON.stringify(record)
  })).json();
  await request('/api/attempts', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: saved.id, dimension: 'recall', outcome: 'prompted', at: '2026-10-28T10:00:00.000Z' })
  });
  const response = await request('/api/attempts', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: saved.id, dimension: 'conversation', outcome: 'flexible', at: '2026-10-28T10:00:00.000Z' })
  });
  assert.equal(response.status, 200);
  const updated = await response.json();
  assert.equal(updated.lastConversationOutcome, 'flexible');
  assert.equal(updated.conversationDueAt, '2026-11-11T10:00:00.000Z');
  assert.equal(updated.lastRecallOutcome, 'prompted');
  assert.equal(updated.recallDueAt, '2026-10-31T10:00:00.000Z');
}));

test('an attempt updates only the chosen record and makes it due later', () => withServer(async request => {
  const saved = await (await request('/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'once-1' }, body: JSON.stringify(record)
  })).json();
  const attempt = await request('/api/attempts', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: saved.id, dimension: 'recall', outcome: 'independent', at: '2026-10-28T10:00:00.000Z' })
  });
  assert.equal(attempt.status, 200);
  assert.equal((await attempt.json()).recallDueAt, '2026-11-04T10:00:00.000Z');
  const due = await (await request('/api/due?at=2026-11-05T10:00:00.000Z&limit=5')).json();
  assert.equal(due.length, 1);
}));

test('root serves a notebook page', () => withServer(async request => {
  const response = await request('/');
  assert.equal(response.status, 200);
  assert.match(await response.text(), /块说/);
}));

test('cat mascot asset is served to the notebook', () => withServer(async request => {
  const response = await request('/kuaikuai.png');
  assert.equal(response.status, 200);
}));

test('JSON reader preserves Chinese characters split across byte chunks', async () => {
  const bytes = Buffer.from(JSON.stringify({ expression: '一杯咖啡' }));
  const split = bytes.indexOf(Buffer.from('咖')) + 1;
  const req = Readable.from([bytes.subarray(0, split), bytes.subarray(split)]);
  req.headers = { 'content-type': 'application/json' };
  const parsed = await readJson(req);
  assert.equal(parsed.expression, '一杯咖啡');
});
