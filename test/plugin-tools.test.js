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
