import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { createServer } from '../src/server.js';
import { openStore } from '../src/learning-records.js';

const suppliedEntry = process.argv[2];
if (!suppliedEntry) throw new Error('Usage: node scripts/verify-installed-plugin.js <installed-dist-index.js>');
const entry = isAbsolute(suppliedEntry) ? suppliedEntry : resolve(suppliedEntry);
const directory = mkdtempSync(join(tmpdir(), 'speaking-chunks-installed-'));
const store = openStore(join(directory, 'records.sqlite'));
const api = createServer(store, { apiToken: 'installed-test-token' });
const client = new Client({ name: 'installed-plugin-verifier', version: '0.1.0' });

try {
  await new Promise(resolveListen => api.listen(0, '127.0.0.1', resolveListen));
  const { port } = api.address();
  const configPath = join(directory, 'config.json');
  writeFileSync(configPath, JSON.stringify({
    apiUrl: `http://127.0.0.1:${port}`,
    apiToken: 'installed-test-token'
  }));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd: process.cwd(),
    env: {
      ...getDefaultEnvironment(),
      SPEAKING_COACH_CONFIG_PATH: configPath
    },
    stderr: 'pipe'
  });
  await client.connect(transport);

  const tools = await client.listTools();
  const names = tools.tools.map(tool => tool.name).sort();
  if (names.join(',') !== 'get_due_items,record_practice,save_expression') throw new Error(`Unexpected tools: ${names.join(', ')}`);

  const due = await client.callTool({ name: 'get_due_items', arguments: { limit: 3 } });
  if (due.isError || due.structuredContent.items.length !== 0) throw new Error('Initial due-items call failed');

  const input = {
    confirmed: true,
    requestId: 'installed-verification-record',
    kind: 'chunk',
    expression: 'a cup of coffee',
    meaning: '一杯咖啡',
    usageRule: 'a cup of + 饮品',
    example: 'I had a cup of coffee.',
    source: 'voice_explicit'
  };
  const first = await client.callTool({ name: 'save_expression', arguments: input });
  const repeated = await client.callTool({ name: 'save_expression', arguments: input });
  const refused = await client.callTool({
    name: 'save_expression',
    arguments: { ...input, confirmed: false, requestId: 'must-not-save' }
  });
  if (first.isError || repeated.isError) throw new Error('Confirmed save failed');
  if (first.structuredContent.record.id !== repeated.structuredContent.record.id) throw new Error('Repeated request created a duplicate');
  if (!refused.isError) throw new Error('Unconfirmed save was not refused');
  if (store.listRecords().length !== 1) throw new Error('Temporary backend does not contain exactly one record');

  const practiced = await client.callTool({ name: 'record_practice', arguments: {
    id: first.structuredContent.record.id, dimension: 'recall', outcome: 'independent'
  } });
  if (practiced.isError || store.listAttempts().length !== 1) throw new Error('Practice outcome was not persisted');

  console.log(`Verified installed plugin: ${names.join(', ')}; confirmed save, duplicate-safe, review persisted, unconfirmed write refused.`);
} finally {
  await client.close().catch(() => {});
  await new Promise(resolveClose => api.close(resolveClose));
  store.close();
  rmSync(directory, { recursive: true, force: true });
}
