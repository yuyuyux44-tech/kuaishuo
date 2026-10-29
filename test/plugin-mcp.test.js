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
  assert.deepEqual(listed.tools.map(tool => tool.name).sort(), ['get_due_items', 'record_practice', 'save_expression']);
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
