import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createRequestHandler } from '../src/server.js';

function requestFor(handler) {
  return (path, headers = {}) => new Promise((resolve, reject) => {
    const req = Readable.from([]);
    req.method = 'GET';
    req.url = path;
    req.headers = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
    let status = 200;
    const chunks = [];
    const res = {
      writeHead(code) { status = code; },
      end(chunk) {
        if (chunk) chunks.push(Buffer.from(chunk));
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status, body: JSON.parse(text) });
      }
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

const store = {
  listRecords: () => [{ expression: 'a cup of coffee' }],
  listDue: () => [{ expression: 'a cup of coffee' }]
};

test('keeps local API compatible when no token is configured', async () => {
  const response = await requestFor(createRequestHandler(store))('/api/due');
  assert.equal(response.status, 200);
  assert.equal(response.body[0].expression, 'a cup of coffee');
});

test('rejects missing and incorrect bearer tokens when protection is configured', async () => {
  const request = requestFor(createRequestHandler(store, { apiToken: 'correct-secret' }));
  const missing = await request('/api/due');
  const incorrect = await request('/api/due', { authorization: 'Bearer wrong-secret' });
  assert.equal(missing.status, 401);
  assert.deepEqual(missing.body, { error: 'unauthorized' });
  assert.equal(incorrect.status, 401);
  assert.deepEqual(incorrect.body, { error: 'unauthorized' });
});

test('accepts the configured bearer token for API routes', async () => {
  const request = requestFor(createRequestHandler(store, { apiToken: 'correct-secret' }));
  const response = await request('/api/due', { authorization: 'Bearer correct-secret' });
  assert.equal(response.status, 200);
  assert.equal(response.body[0].expression, 'a cup of coffee');
});
