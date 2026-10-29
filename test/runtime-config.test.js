import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRuntimeConfig } from '../plugin/speaking-chunks/server/runtime-config.js';

test('loads the shared personal config used by backend and installed plugin', t => {
  const directory = mkdtempSync(join(tmpdir(), 'speaking-config-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const configPath = join(directory, 'config.json');
  writeFileSync(configPath, JSON.stringify({ apiUrl: 'http://127.0.0.1:9000', apiToken: 'shared-secret' }));
  assert.deepEqual(loadRuntimeConfig({ env: {}, configPath }), {
    apiUrl: 'http://127.0.0.1:9000',
    apiToken: 'shared-secret'
  });
});

test('environment overrides personal config without writing secrets into the plugin', t => {
  const directory = mkdtempSync(join(tmpdir(), 'speaking-config-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const configPath = join(directory, 'config.json');
  writeFileSync(configPath, JSON.stringify({ apiUrl: 'http://127.0.0.1:9000', apiToken: 'file-secret' }));
  assert.deepEqual(loadRuntimeConfig({
    env: { SPEAKING_COACH_API_URL: 'https://example.test', SPEAKING_COACH_API_TOKEN: 'env-secret' },
    configPath
  }), { apiUrl: 'https://example.test', apiToken: 'env-secret' });
});

test('missing personal config keeps the unauthenticated local-development default', () => {
  assert.deepEqual(loadRuntimeConfig({ env: {}, configPath: 'Z:/definitely-missing/config.json' }), {
    apiUrl: 'http://127.0.0.1:8787',
    apiToken: undefined
  });
});
