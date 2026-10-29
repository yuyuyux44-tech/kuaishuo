import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from './learning-records.js';
import { createServer } from './server.js';
import { loadRuntimeConfig } from '../plugin/speaking-chunks/server/runtime-config.js';

const config = loadRuntimeConfig();
mkdirSync('data', { recursive: true });
const store = openStore(join('data', 'learning.sqlite'));
const server = createServer(store, { apiToken: config.apiToken });
const port = Number(process.env.PORT || 8787);
server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`学习记录本已启动：http://127.0.0.1:${port}\n`);
});
process.on('SIGINT', () => { server.close(); store.close(); process.exit(0); });
