import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from './learning-records.js';
import { createServer } from './server.js';

mkdirSync('data', { recursive: true });
const store = openStore(join('data', 'learning.sqlite'));
const server = createServer(store, { apiToken: process.env.SPEAKING_COACH_API_TOKEN });
server.listen(8787, '127.0.0.1', () => {
  process.stdout.write('学习记录本已启动：http://127.0.0.1:8787\n');
});
process.on('SIGINT', () => { server.close(); store.close(); process.exit(0); });
