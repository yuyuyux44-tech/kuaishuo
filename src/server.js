import { createServer as nodeCreateServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { timingSafeEqual } from 'node:crypto';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/save-record.js': ['save-record.js', 'text/javascript; charset=utf-8'],
  '/record-presentation.js': ['record-presentation.js', 'text/javascript; charset=utf-8'],
  '/notebook-view.js': ['notebook-view.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/home.css': ['home.css', 'text/css; charset=utf-8'],
  '/home-motion.js': ['home-motion.js', 'text/javascript; charset=utf-8'],
  '/home-poses.png': ['home-poses.png', 'image/png'],
  '/kuaikuai.png': ['kuaikuai.png', 'image/png'],
  '/kuaikuai-hero.png': ['kuaikuai-hero.png', 'image/png'],
  '/kuaikuai-poses.png': ['kuaikuai-poses.png', 'image/png'],
  '/wand-cursor.svg': ['wand-cursor.svg', 'image/svg+xml'],
  '/paw-cursor.svg': ['paw-cursor.svg', 'image/svg+xml'],
  '/paw.svg': ['paw.svg', 'image/svg+xml']
};

function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

export async function readJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new TypeError('JSON content-type required');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 20_000) throw new TypeError('request too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new TypeError('invalid JSON'); }
}

function authorized(header, apiToken) {
  if (!apiToken) return true;
  const expected = Buffer.from(`Bearer ${apiToken}`);
  const actual = Buffer.from(typeof header === 'string' ? header : '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createRequestHandler(store, options = {}) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/') && !authorized(req.headers.authorization, options.apiToken)) {
        return json(res, 401, { error: 'unauthorized' });
      }
      if (req.method === 'POST' && url.pathname === '/api/sessions') {
        const input = await readJson(req);
        return json(res, 201, store.startLearningSession(req.headers['idempotency-key'], input.at));
      }
      const endSession = /^\/api\/sessions\/([^/]+)\/end$/.exec(url.pathname);
      if (req.method === 'POST' && endSession) {
        const input = await readJson(req);
        return json(res, 200, store.endLearningSession(endSession[1], input.at));
      }
      if (req.method === 'GET' && url.pathname === '/api/review/overview') {
        return json(res, 200, store.getReviewOverview(url.searchParams.get('at') ?? undefined));
      }
      if (req.method === 'POST' && url.pathname === '/api/review/rounds') {
        const input = await readJson(req);
        return json(res, 201, store.startReviewRound({ ...input, requestId: req.headers['idempotency-key'] }));
      }
      const reviewRound = /^\/api\/review\/rounds\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && reviewRound) {
        return json(res, 200, store.getReviewRound(reviewRound[1],
          Number(url.searchParams.get('cursor') ?? 0), Number(url.searchParams.get('limit') ?? 5),
          url.searchParams.get('at') ?? new Date().toISOString()));
      }
      const reviewAction = /^\/api\/review\/rounds\/([^/]+)\/(answers|progress|stop)$/.exec(url.pathname);
      if (req.method === 'GET' && reviewAction?.[2] === 'progress') {
        return json(res, 200, store.getReviewProgress(reviewAction[1]));
      }
      if (req.method === 'POST' && reviewAction?.[2] === 'answers') {
        const input = await readJson(req);
        return json(res, 200, store.recordReviewAnswer({ ...input, roundId: reviewAction[1],
          requestId: req.headers['idempotency-key'] }));
      }
      if (req.method === 'POST' && reviewAction?.[2] === 'stop') {
        const input = await readJson(req);
        return json(res, 200, store.stopReviewRound(reviewAction[1], input.at));
      }
      const revisionProposal = /^\/api\/records\/([^/]+)\/revision-proposal$/.exec(url.pathname);
      if (req.method === 'POST' && revisionProposal) {
        const input = await readJson(req);
        return json(res, 200, store.proposeRecordRevision(revisionProposal[1], input));
      }
      const revisions = /^\/api\/records\/([^/]+)\/revisions$/.exec(url.pathname);
      if (req.method === 'GET' && revisions) {
        return json(res, 200, store.listRecordRevisions(revisions[1]));
      }
      if (req.method === 'POST' && revisions) {
        const input = await readJson(req);
        return json(res, 200, store.confirmRecordRevision(revisions[1], input, req.headers['idempotency-key']));
      }
      if (req.method === 'GET' && url.pathname === '/api/records') return json(res, 200, store.listRecords());
      if (req.method === 'GET' && url.pathname === '/api/attempts') return json(res, 200, store.listAttempts(url.searchParams.get('since') ?? undefined));
      if (req.method === 'GET' && url.pathname === '/api/due') {
        const limit = Number(url.searchParams.get('limit') ?? 5);
        return json(res, 200, store.listDue(url.searchParams.get('at') ?? new Date().toISOString(), limit));
      }
      if (req.method === 'POST' && url.pathname === '/api/records') {
        const input = await readJson(req);
        const requestId = req.headers['idempotency-key'];
        return json(res, 201, store.createRecord(input, requestId));
      }
      if (req.method === 'POST' && url.pathname === '/api/attempts') {
        const input = await readJson(req);
        return json(res, 200, store.recordAttempt(input.id, input.dimension, input.outcome, input.at ?? new Date().toISOString()));
      }
      if (req.method === 'GET' && assets[url.pathname]) {
        const [name, type] = assets[url.pathname];
        const bytes = await readFile(join(publicDir, name));
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
        return res.end(bytes);
      }
      return json(res, 404, { error: 'not found' });
    } catch (error) {
      const status = error instanceof RangeError ? 404 : error instanceof TypeError || error instanceof SyntaxError ? 400 : 500;
      return json(res, status, { error: status === 500 ? '数据读取或保存失败，请稍后重试' : error.message });
    }
  };
}

export function createServer(store, options) {
  return nodeCreateServer(createRequestHandler(store, options));
}
