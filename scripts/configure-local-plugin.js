import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { defaultConfigPath } from '../plugin/speaking-chunks/server/runtime-config.js';

const configPath = defaultConfigPath();
let existing = {};
try { existing = JSON.parse(readFileSync(configPath, 'utf8')); }
catch (error) { if (error?.code !== 'ENOENT') throw error; }

const apiUrl = existing.apiUrl || 'http://127.0.0.1:8787';
const apiToken = existing.apiToken || randomBytes(32).toString('hex');
new URL(apiUrl);
mkdirSync(dirname(configPath), { recursive: true });
writeFileSync(configPath, `${JSON.stringify({ apiUrl, apiToken }, null, 2)}\n`, { mode: 0o600 });
console.log(`Personal plugin config is ready at ${configPath}. The token was not printed.`);
