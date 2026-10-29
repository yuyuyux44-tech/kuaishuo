import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function defaultConfigPath() {
  return join(homedir(), '.speaking-coach', 'config.json');
}

function readPersonalConfig(configPath) {
  try {
    return JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    throw new Error(`cannot read speaking coach config: ${error.message}`);
  }
}

export function loadRuntimeConfig({ env = process.env, configPath = env.SPEAKING_COACH_CONFIG_PATH || defaultConfigPath() } = {}) {
  const saved = readPersonalConfig(configPath);
  const apiUrl = env.SPEAKING_COACH_API_URL || saved.apiUrl || 'http://127.0.0.1:8787';
  const apiToken = env.SPEAKING_COACH_API_TOKEN || saved.apiToken || undefined;
  const parsed = new URL(apiUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('speaking coach apiUrl must use http or https');
  if (apiToken !== undefined && (typeof apiToken !== 'string' || !apiToken.trim())) {
    throw new Error('speaking coach apiToken must be a non-empty string');
  }
  return { apiUrl: parsed.toString().replace(/\/$/, ''), apiToken };
}
