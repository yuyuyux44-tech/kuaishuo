import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { openStore } from '../src/learning-records.js';
import { createServer, readJson } from '../src/server.js';

async function withServer(run) {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-coach-api-'));
  const store = openStore(join(dir, 'records.sqlite'));
  const server = createServer(store);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await run(base); }
  finally {
    await new Promise(resolve => server.close(resolve));
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const record = {
  kind: 'pattern', expression: 'want to + verb', meaning: '想要做某事',
  usageRule: 'to 后接动词原形', example: 'I want to go home.',
  pronunciationTarget: 'want to → wanna', source: 'manual'
};

test('API saves one record and lists it for the notebook', () => withServer(async base => {
  const saved = await fetch(`${base}/api/records`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'once-1' },
    body: JSON.stringify(record)
  });
  assert.equal(saved.status, 201);
  const body = await saved.json();
  assert.equal(body.expression, record.expression);
  const list = await (await fetch(`${base}/api/records`)).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, body.id);
}));

test('repeating a save request keeps one record', () => withServer(async base => {
  const send = () => fetch(`${base}/api/records`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'once-1' },
    body: JSON.stringify(record)
  });
  const first = await (await send()).json();
  const second = await (await send()).json();
  assert.equal(first.id, second.id);
  assert.equal((await (await fetch(`${base}/api/records`)).json()).length, 1);
}));

test('invalid input does not create a record', () => withServer(async base => {
  const response = await fetch(`${base}/api/records`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'bad-1' },
    body: JSON.stringify({ ...record, expression: '' })
  });
  assert.equal(response.status, 400);
  assert.equal((await (await fetch(`${base}/api/records`)).json()).length, 0);
}));

test('an attempt updates only the chosen record and makes it due later', () => withServer(async base => {
  const saved = await (await fetch(`${base}/api/records`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'once-1' }, body: JSON.stringify(record)
  })).json();
  const attempt = await fetch(`${base}/api/attempts`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: saved.id, dimension: 'recall', outcome: 'independent', at: '2026-10-28T10:00:00.000Z' })
  });
  assert.equal(attempt.status, 200);
  assert.equal((await attempt.json()).recallDueAt, '2026-11-04T10:00:00.000Z');
  const due = await (await fetch(`${base}/api/due?at=2026-11-05T10:00:00.000Z&limit=5`)).json();
  assert.equal(due.length, 1);
}));

test('root serves a notebook page', () => withServer(async base => {
  const response = await fetch(base);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /口语学习记录本/);
}));

test('JSON reader preserves Chinese characters split across byte chunks', async () => {
  const bytes = Buffer.from(JSON.stringify({ expression: '一杯咖啡' }));
  const split = bytes.indexOf(Buffer.from('咖')) + 1;
  const req = Readable.from([bytes.subarray(0, split), bytes.subarray(split)]);
  req.headers = { 'content-type': 'application/json' };
  const parsed = await readJson(req);
  assert.equal(parsed.expression, '一杯咖啡');
});
