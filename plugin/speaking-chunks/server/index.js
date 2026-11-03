#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';
import { createApiClient } from './api-client.js';
import { loadRuntimeConfig } from './runtime-config.js';
import { getDueItems, saveExpression } from './tools.js';

function success(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

function failure(error) {
  return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'plugin tool failed' }] };
}

export function createSpeakingChunksServer(apiClient) {
  const server = new McpServer({ name: 'speaking-chunks', version: '0.1.0' });

  server.registerTool('get_due_items', {
    description: 'Read a small set of due English speaking items before practice. Never invent saved history if this fails.',
    inputSchema: {
      limit: z.number().int().min(1).max(5).optional().describe('Number of due items, from 1 to 5'),
      at: z.iso.datetime().optional().describe('ISO time used only for deterministic tests')
    },
    outputSchema: { items: z.array(z.record(z.string(), z.unknown())) }
  }, async input => {
    try { return success({ items: await getDueItems(input, apiClient) }); }
    catch (error) { return failure(error); }
  });

  server.registerTool('save_expression', {
    description: 'Save one useful expression only after the learner explicitly confirms. Never infer confirmation.',
    inputSchema: {
      confirmed: z.boolean().describe('Must be true only after explicit learner confirmation'),
      requestId: z.string().min(1).max(128),
      kind: z.enum(['chunk', 'pattern', 'word']),
      expression: z.string().min(1).max(2000),
      meaning: z.string().min(1).max(2000),
      usageRule: z.string().min(1).max(2000),
      example: z.string().min(1).max(2000),
      pronunciationTarget: z.string().max(2000).optional(),
      sessionId: z.string().optional(),
      topic: z.string().max(2000).optional(),
      originalContext: z.string().max(2000).optional(),
      source: z.enum(['voice_explicit', 'voice_suggested'])
    },
    outputSchema: { record: z.record(z.string(), z.unknown()) }
  }, async input => {
    try { return success({ record: await saveExpression(input, apiClient) }); }
    catch (error) { return failure(error); }
  });
  server.registerTool('record_practice', {
    description: 'Persist an observed practice outcome for one saved expression. Use unassessed when speech audio cannot be judged reliably.',
    inputSchema: {
      id: z.string().min(1),
      dimension: z.enum(['recall', 'conversation', 'pronunciation']),
      outcome: z.enum(['missed', 'prompted', 'independent', 'flexible', 'unassessed'])
    },
    outputSchema: { record: z.record(z.string(), z.unknown()) }
  }, async input => {
    try { return success({ record: await apiClient.recordAttempt(input) }); }
    catch (error) { return failure(error); }
  });
  const iso = z.iso.datetime().optional();
  const id = z.string().min(1).max(128);
  const wrap = (key, action) => async input => {
    try { return success({ [key]: await action(input) }); }
    catch (error) { return failure(error); }
  };
  server.registerTool('start_learning_session', {
    description: 'Start a distinct speaking session; use once at the opening. A new session closes the previous one. Retrying the same request ID reuses it.',
    inputSchema: { requestId: id, at: iso },
    outputSchema: { session: z.record(z.string(), z.unknown()) }
  }, wrap('session', input => apiClient.startLearningSession(input.requestId, input.at)));
  server.registerTool('get_review_overview', {
    description: 'Read counts of new-unreviewed and older-due expressions, plus any unfinished round. Use before asking full or partial review.',
    inputSchema: { at: iso },
    outputSchema: { newCount: z.number(), historicalDueCount: z.number(), unfinishedRound: z.unknown() }
  }, async input => {
    try { return success(await apiClient.getReviewOverview(input.at)); }
    catch (error) { return failure(error); }
  });
  server.registerTool('start_review_round', {
    description: 'Persist the full or partial review queue. An unfinished round resumes; never invent or extend its target list.',
    inputSchema: { mode: z.enum(['full', 'partial']), requestId: id, at: iso },
    outputSchema: { round: z.record(z.string(), z.unknown()) }
  }, wrap('round', input => apiClient.startReviewRound(input)));
  server.registerTool('get_review_page', {
    description: 'Read the next page of persisted target items. Use recordId and item id from the response for each question.',
    inputSchema: { roundId: id, cursor: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(20).optional(), at: iso },
    outputSchema: { page: z.record(z.string(), z.unknown()) }
  }, wrap('page', input => apiClient.getReviewRound(input.roundId, input.cursor, input.limit, input.at)));
  server.registerTool('record_review_answer', {
    description: 'Record an actual learner answer for a persisted review item. A wrong answer stays in the round for later retry; never grade from model memory alone.',
    inputSchema: { roundId: id, itemId: id, requestId: id,
      outcome: z.enum(['missed', 'prompted', 'independent']),
      spokenExpression: z.string().max(2000), at: iso },
    outputSchema: { progress: z.record(z.string(), z.unknown()) }
  }, wrap('progress', input => apiClient.recordReviewAnswer(input)));
  server.registerTool('get_review_progress', {
    description: 'Read persisted pass, retry and unstarted counts before reporting completion.',
    inputSchema: { roundId: id },
    outputSchema: { progress: z.record(z.string(), z.unknown()) }
  }, wrap('progress', input => apiClient.getReviewProgress(input.roundId)));
  server.registerTool('stop_review_round', {
    description: 'Stop the current review when time runs out or the learner ends it. Keep unstarted items pending and report actual progress.',
    inputSchema: { roundId: id, at: iso },
    outputSchema: { progress: z.record(z.string(), z.unknown()) }
  }, wrap('progress', input => apiClient.stopReviewRound(input.roundId, input.at)));
  const revisionFields = {
    recordId: id, reason: z.string().min(1).max(2000),
    expression: z.string().max(2000).optional(),
    meaning: z.string().max(2000).optional(),
    usageRule: z.string().max(2000).optional(),
    example: z.string().max(2000).optional(),
    pronunciationTarget: z.string().max(2000).optional(),
    topic: z.string().max(2000).optional(),
    originalContext: z.string().max(2000).optional()
  };
  server.registerTool('propose_record_revision', {
    description: 'Preview a more natural replacement for an old expression without changing the saved record.',
    inputSchema: revisionFields,
    outputSchema: { proposal: z.record(z.string(), z.unknown()) }
  }, wrap('proposal', ({ recordId, ...revision }) => apiClient.proposeRecordRevision(recordId, revision)));
  server.registerTool('confirm_record_revision', {
    description: 'Replace the same old record and keep history only after the learner explicitly approves this proposed correction.',
    inputSchema: { ...revisionFields, requestId: id, confirmed: z.boolean() },
    outputSchema: { record: z.record(z.string(), z.unknown()) }
  }, wrap('record', ({ recordId, requestId, ...revision }) => {
    if (revision.confirmed !== true) throw new TypeError('explicit confirmation is required');
    return apiClient.confirmRecordRevision(recordId, revision, requestId);
  }));
  return server;
}

export async function runStdio() {
  const config = loadRuntimeConfig();
  const apiClient = createApiClient({
    baseUrl: config.apiUrl,
    token: config.apiToken
  });
  const server = createSpeakingChunksServer(apiClient);
  await server.connect(new StdioServerTransport());
  console.error('speaking-chunks MCP server running on stdio');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runStdio().catch(error => { console.error(error); process.exitCode = 1; });
}
