import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../plugin/speaking-chunks/server/api-client.js';
import { getDueItems, saveExpression } from '../plugin/speaking-chunks/server/tools.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('getDueItems validates limit before calling the backend', async () => {
  let calls = 0;
  const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl: async () => { calls++; return jsonResponse(200, []); } });
  for (const limit of [0, 1.5, 6, '3']) {
    await assert.rejects(() => getDueItems({ limit }, client), /limit/i);
  }
  assert.equal(calls, 0);
});

test('getDueItems sends bearer auth and returns backend records', async () => {
  let observed;
  const client = createApiClient({
    baseUrl: 'https://example.test/base/', token: 'secret',
    fetchImpl: async (url, options) => {
      observed = { url: String(url), options };
      return jsonResponse(200, [{ expression: 'a cup of coffee' }]);
    }
  });
  const result = await getDueItems({ limit: 2, at: '2026-10-29T10:00:00.000Z' }, client);
  assert.equal(result[0].expression, 'a cup of coffee');
  assert.match(observed.url, /api\/due\?limit=2&at=2026-10-29T10%3A00%3A00\.000Z$/);
  assert.equal(observed.options.headers.authorization, 'Bearer secret');
});

test('saveExpression refuses unconfirmed or invalid-source writes without a request', async () => {
  let calls = 0;
  const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl: async () => { calls++; return jsonResponse(201, {}); } });
  const valid = {
    confirmed: true, requestId: 'voice-1', kind: 'chunk', expression: 'a cup of coffee',
    meaning: '一杯咖啡', usageRule: 'a cup of + 饮品', example: 'I had a cup of coffee.', source: 'voice_explicit'
  };
  for (const confirmed of [undefined, false, 'true']) {
    await assert.rejects(() => saveExpression({ ...valid, confirmed }, client), /confirm/i);
  }
  await assert.rejects(() => saveExpression({ ...valid, source: 'manual' }, client), /source/i);
  assert.equal(calls, 0);
});

test('saveExpression sends structured data and the idempotency key after confirmation', async () => {
  let observed;
  const client = createApiClient({
    baseUrl: 'http://example.test',
    fetchImpl: async (url, options) => { observed = { url: String(url), options }; return jsonResponse(201, { id: 'record-1' }); }
  });
  const saved = await saveExpression({
    confirmed: true, requestId: 'voice-1', kind: 'pattern', expression: 'want to + verb',
    meaning: '想做某事', usageRule: 'to 后接原形', example: 'I want to go home.',
    pronunciationTarget: 'want to 可在随意口语中弱化', source: 'voice_suggested'
  }, client);
  assert.equal(saved.id, 'record-1');
  assert.equal(observed.url, 'http://example.test/api/records');
  assert.equal(observed.options.headers['idempotency-key'], 'voice-1');
  assert.equal(JSON.parse(observed.options.body).source, 'voice_suggested');
  assert.equal('confirmed' in JSON.parse(observed.options.body), false);
});

test('API client reports HTTP failures and non-JSON responses without claiming success', async () => {
  const failed = createApiClient({ baseUrl: 'http://example.test', fetchImpl: async () => jsonResponse(503, { error: 'down' }) });
  await assert.rejects(() => getDueItems({}, failed), /503.*down/i);
  const invalid = createApiClient({ baseUrl: 'http://example.test', fetchImpl: async () => new Response('oops', { status: 200 }) });
  await assert.rejects(() => getDueItems({}, invalid), /invalid.*json/i);
});

test('review API client carries session, queue and answer request IDs to the backend', async () => {
  const seen = [];
  const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl: async (url, options) => {
    seen.push({ path: new URL(url).pathname, options });
    return jsonResponse(200, { ok: true });
  } });
  await client.startLearningSession('session-1', '2026-11-03T10:00:00.000Z');
  await client.getReviewOverview('2026-11-03T10:00:00.000Z');
  await client.startReviewRound({ mode: 'partial', requestId: 'round-1' });
  await client.getReviewRound('round-id', 0, 3);
  await client.recordReviewAnswer({ roundId: 'round-id', itemId: 'item-id',
    requestId: 'answer-1', outcome: 'independent', spokenExpression: 'I want to go home.' });
  await client.getReviewProgress('round-id');
  assert.deepEqual(seen.map(item => item.path), [
    '/api/sessions', '/api/review/overview', '/api/review/rounds',
    '/api/review/rounds/round-id', '/api/review/rounds/round-id/answers',
    '/api/review/rounds/round-id/progress'
  ]);
  assert.equal(seen[0].options.headers['idempotency-key'], 'session-1');
  assert.equal(seen[2].options.headers['idempotency-key'], 'round-1');
  assert.equal(seen[4].options.headers['idempotency-key'], 'answer-1');
});

test('revision client previews without a write key and confirms with an idempotency key', async () => {
  const seen = [];
  const client = createApiClient({ baseUrl: 'http://example.test', fetchImpl: async (url, options) => {
    seen.push({ url: String(url), options });
    return jsonResponse(200, {});
  } });
  await client.proposeRecordRevision('record-1', { expression: 'better', reason: 'natural' });
  await client.confirmRecordRevision('record-1', { confirmed: true, expression: 'better', reason: 'natural' }, 'revision-1');
  assert.match(seen[0].url, /revision-proposal$/);
  assert.equal(seen[0].options.headers['idempotency-key'], undefined);
  assert.match(seen[1].url, /revisions$/);
  assert.equal(seen[1].options.headers['idempotency-key'], 'revision-1');
});
