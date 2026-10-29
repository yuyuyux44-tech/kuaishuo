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
