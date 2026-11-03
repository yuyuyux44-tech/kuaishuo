import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createSpeakingChunksServer } from '../plugin/speaking-chunks/server/index.js';
import { createApiClient } from '../plugin/speaking-chunks/server/api-client.js';
import { createServer } from '../src/server.js';
import { openStore } from '../src/learning-records.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function connectedPair(apiClient) {
  const server = createSpeakingChunksServer(apiClient);
  const client = new Client({ name: 'speaking-chunks-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, server };
}

test('MCP server exposes read, save, and review tools', async t => {
  const pair = await connectedPair({ listDue: async () => [], createRecord: async () => ({}) });
  t.after(async () => { await pair.client.close(); await pair.server.close(); });
  const listed = await pair.client.listTools();
  assert.deepEqual(listed.tools.map(tool => tool.name).sort(), [
    'confirm_record_revision', 'get_due_items', 'get_review_overview', 'get_review_page',
    'get_review_progress', 'propose_record_revision', 'record_practice',
    'record_review_answer', 'save_expression', 'start_learning_session',
    'start_review_round', 'stop_review_round'
  ]);
});

test('record_practice writes an assessed result to the requested dimension', async t => {
  const calls = [];
  const pair = await connectedPair({ listDue: async () => [], createRecord: async () => ({}), recordAttempt: async input => { calls.push(input); return { id: input.id, recallDueAt: 'later' }; } });
  t.after(async () => { await pair.client.close(); await pair.server.close(); });
  const result = await pair.client.callTool({ name: 'record_practice', arguments: { id: 'one', dimension: 'recall', outcome: 'independent' } });
  assert.equal(result.isError, undefined);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { id: 'one', dimension: 'recall', outcome: 'independent' });
});

test('get_due_items returns structured records through MCP', async t => {
  const pair = await connectedPair({
    listDue: async () => [{ id: 'one', expression: 'a cup of coffee' }],
    createRecord: async () => ({})
  });
  t.after(async () => { await pair.client.close(); await pair.server.close(); });
  const result = await pair.client.callTool({ name: 'get_due_items', arguments: { limit: 2 } });
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.items[0].expression, 'a cup of coffee');
});

test('save_expression rejects missing confirmation at the MCP boundary', async t => {
  let writes = 0;
  const pair = await connectedPair({ listDue: async () => [], createRecord: async () => { writes++; return {}; } });
  t.after(async () => { await pair.client.close(); await pair.server.close(); });
  const result = await pair.client.callTool({
    name: 'save_expression', arguments: {
      confirmed: false, requestId: 'voice-1', kind: 'chunk', expression: 'a cup of coffee',
      meaning: '一杯咖啡', usageRule: 'a cup of + 饮品', example: 'I had a cup of coffee.', source: 'voice_explicit'
    }
  });
  assert.equal(result.isError, true);
  assert.equal(writes, 0);
});

test('MCP saves once through the real HTTP API and refuses an unconfirmed write', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-chunks-mcp-'));
  const store = openStore(join(dir, 'records.sqlite'));
  const httpServer = createServer(store, { apiToken: 'test-token' });
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const pair = await connectedPair(createApiClient({ baseUrl: `http://127.0.0.1:${port}`, token: 'test-token' }));
  t.after(async () => {
    await pair.client.close(); await pair.server.close();
    await new Promise(resolve => httpServer.close(resolve));
    store.close(); rmSync(dir, { recursive: true, force: true });
  });
  const args = {
    confirmed: true, requestId: 'same-request', kind: 'chunk', expression: 'a cup of coffee',
    meaning: '一杯咖啡', usageRule: 'a cup of + 饮品', example: 'I had a cup of coffee.', source: 'voice_explicit'
  };
  const first = await pair.client.callTool({ name: 'save_expression', arguments: args });
  const second = await pair.client.callTool({ name: 'save_expression', arguments: args });
  const refused = await pair.client.callTool({ name: 'save_expression', arguments: { ...args, confirmed: false, requestId: 'refused' } });
  assert.equal(first.isError, undefined, JSON.stringify(first));
  assert.equal(first.structuredContent.record.id, second.structuredContent.record.id);
  assert.equal(refused.isError, true);
  assert.equal(store.listRecords().length, 1);
});

test('MCP review tools keep target IDs and report backend progress', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-review-mcp-'));
  const store = openStore(join(dir, 'records.sqlite'));
  const httpServer = createServer(store, { apiToken: 'test-token' });
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const pair = await connectedPair(createApiClient({ baseUrl: `http://127.0.0.1:${httpServer.address().port}`, token: 'test-token' }));
  t.after(async () => {
    await pair.client.close(); await pair.server.close();
    await new Promise(resolve => httpServer.close(resolve));
    store.close(); rmSync(dir, { recursive: true, force: true });
  });
  const session = await pair.client.callTool({ name: 'start_learning_session', arguments: { requestId: 'session-1' } });
  const sessionId = session.structuredContent.session.id;
  const saved = await pair.client.callTool({ name: 'save_expression', arguments: {
    confirmed: true, requestId: 'save-1', kind: 'chunk', expression: 'a cup of coffee',
    meaning: '一杯咖啡', usageRule: 'a cup of + 饮品', example: 'I had a cup of coffee.',
    source: 'voice_explicit', sessionId, topic: 'breakfast', originalContext: 'I had coffee this morning.'
  } });
  assert.equal(saved.isError, undefined);
  await pair.client.callTool({ name: 'start_learning_session', arguments: { requestId: 'session-2' } });
  const overview = await pair.client.callTool({ name: 'get_review_overview', arguments: {} });
  assert.equal(overview.structuredContent.newCount, 1);
  const roundResult = await pair.client.callTool({ name: 'start_review_round', arguments: { mode: 'full', requestId: 'round-1' } });
  const roundId = roundResult.structuredContent.round.roundId;
  const page = await pair.client.callTool({ name: 'get_review_page', arguments: { roundId } });
  const item = page.structuredContent.page.items[0];
  assert.equal(item.recordId, saved.structuredContent.record.id);
  const result = await pair.client.callTool({ name: 'record_review_answer', arguments: {
    roundId, itemId: item.id, requestId: 'answer-1', outcome: 'independent', spokenExpression: 'I had a cup of coffee.'
  } });
  assert.equal(result.structuredContent.progress.passed, 1);
});

test('MCP cannot replace an old expression without explicit learner confirmation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-revision-mcp-'));
  const store = openStore(join(dir, 'records.sqlite'));
  const original = store.createRecord({ kind: 'chunk', expression: 'content creation',
    meaning: '内容创作', usageRule: 'noun phrase', example: 'I start doing content creation.', source: 'manual' }, 'old');
  const httpServer = createServer(store);
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const pair = await connectedPair(createApiClient({ baseUrl: `http://127.0.0.1:${httpServer.address().port}` }));
  t.after(async () => {
    await pair.client.close(); await pair.server.close();
    await new Promise(resolve => httpServer.close(resolve));
    store.close(); rmSync(dir, { recursive: true, force: true });
  });
  const revision = { recordId: original.id, expression: 'create content',
    example: 'I started creating content.', reason: 'Natural spoken wording' };
  const proposal = await pair.client.callTool({ name: 'propose_record_revision', arguments: revision });
  assert.equal(proposal.structuredContent.proposal.after.expression, 'create content');
  assert.equal(store.getRecord(original.id).expression, 'content creation');
  const refused = await pair.client.callTool({ name: 'confirm_record_revision',
    arguments: { ...revision, requestId: 'revision-1', confirmed: false } });
  assert.equal(refused.isError, true);
  const accepted = await pair.client.callTool({ name: 'confirm_record_revision',
    arguments: { ...revision, requestId: 'revision-1', confirmed: true } });
  assert.equal(accepted.structuredContent.record.id, original.id);
  assert.equal(store.listRecordRevisions(original.id).length, 1);
});
