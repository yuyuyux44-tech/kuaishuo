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
  const required = [
    'confirm_record_revision', 'get_review_overview', 'get_review_page', 'get_review_progress',
    'propose_record_revision', 'record_review_answer', 'save_expression',
    'start_learning_session', 'start_review_round'
  ];
  if (!required.every(name => names.includes(name))) throw new Error(`Missing tools: ${required.filter(name => !names.includes(name)).join(', ')}`);

  const due = await client.callTool({ name: 'get_due_items', arguments: { limit: 3 } });
  if (due.isError || due.structuredContent.items.length !== 0) throw new Error('Initial due-items call failed');

  const started = await client.callTool({ name: 'start_learning_session', arguments: { requestId: 'verification-session-1' } });
  if (started.isError) throw new Error('Learning session did not start');
  const input = {
    confirmed: true,
    requestId: 'installed-verification-record',
    kind: 'chunk',
    expression: 'a cup of coffee',
    meaning: '一杯咖啡',
    usageRule: 'a cup of + 饮品',
    example: 'I had a cup of coffee.',
    source: 'voice_explicit',
    sessionId: started.structuredContent.session.id,
    topic: 'breakfast', originalContext: 'I described what I had for breakfast.'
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

  await client.callTool({ name: 'start_learning_session', arguments: { requestId: 'verification-session-2' } });
  const overview = await client.callTool({ name: 'get_review_overview', arguments: {} });
  if (overview.isError || overview.structuredContent.newCount !== 1) throw new Error('New expression was not queued for review');
  const round = await client.callTool({ name: 'start_review_round', arguments: { requestId: 'verification-round', mode: 'full' } });
  if (round.isError) throw new Error('Review round did not start');
  const roundId = round.structuredContent.round.roundId;
  const page = await client.callTool({ name: 'get_review_page', arguments: { roundId } });
  const item = page.structuredContent?.page.items[0];
  if (!item || item.recordId !== first.structuredContent.record.id) throw new Error('Review target was not the saved record');
  const answer = await client.callTool({ name: 'record_review_answer', arguments: {
    roundId, itemId: item.id, requestId: 'verification-answer', outcome: 'independent',
    spokenExpression: 'I had a cup of coffee.'
  } });
  if (answer.isError || answer.structuredContent.progress.passed !== 1) throw new Error('Review result was not persisted');
  const revision = { recordId: item.recordId, expression: 'a mug of coffee',
    example: 'I had a mug of coffee.', reason: 'Verification of correction history' };
  const proposal = await client.callTool({ name: 'propose_record_revision', arguments: revision });
  if (proposal.isError || store.getRecord(item.recordId).expression !== 'a cup of coffee') throw new Error('Proposal unexpectedly changed record');
  const confirmed = await client.callTool({ name: 'confirm_record_revision', arguments: {
    ...revision, requestId: 'verification-revision', confirmed: true
  } });
  if (confirmed.isError || store.listRecordRevisions(item.recordId).length !== 1) throw new Error('Confirmed revision did not preserve history');

  console.log(`Verified installed plugin ${names.length} tools: confirmed save, persisted review, correction history and refusal without consent.`);
} finally {
  await client.close().catch(() => {});
  await new Promise(resolveClose => api.close(resolveClose));
  store.close();
  rmSync(directory, { recursive: true, force: true });
}
