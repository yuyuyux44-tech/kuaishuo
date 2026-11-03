import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/learning-records.js';

const at = '2026-11-03T10:00:00.000Z';
const sample = {
  kind: 'pattern', expression: 'want to + verb', meaning: '想要做某事',
  usageRule: 'to 后接动词原形', example: 'I want to go home.', source: 'manual'
};

function withStore(run) {
  const dir = mkdtempSync(join(tmpdir(), 'review-rounds-'));
  const path = join(dir, 'records.sqlite');
  const stores = [];
  const open = () => { const store = openStore(path); stores.push(store); return store; };
  try { run(open); }
  finally {
    for (const store of stores) { try { store.close(); } catch {} }
    rmSync(dir, { recursive: true, force: true });
  }
}

function save(store, requestId, extra = {}) {
  return store.createRecord({ ...sample, expression: requestId, ...extra }, requestId);
}

test('new learning session closes the previous session but does not erase its records', () => withStore(open => {
  const store = open();
  const previous = store.startLearningSession('session-1', '2026-11-02T09:00:00.000Z');
  const record = save(store, 'session-expression', { sessionId: previous.id });
  store.startLearningSession('session-2', at);
  assert.deepEqual(store.listNewUnreviewed().map(item => item.id), [record.id]);
}));

test('partial review selects one third of new records plus at most three older due records', () => withStore(open => {
  const store = open();
  const session = store.startLearningSession('session-1', '2026-11-02T09:00:00.000Z');
  const fresh = Array.from({ length: 7 }, (_, i) => save(store, `fresh-${i}`, { sessionId: session.id }));
  store.endLearningSession(session.id, '2026-11-02T09:30:00.000Z');
  const older = Array.from({ length: 4 }, (_, i) => save(store, `older-${i}`));
  const overview = store.getReviewOverview(at);
  assert.equal(overview.newCount, 7);
  assert.equal(overview.historicalDueCount, 4);
  const round = store.startReviewRound({ mode: 'partial', requestId: 'round-1', at });
  assert.equal(round.total, 6);
  assert.equal(round.items.filter(item => item.source === 'new').length, 3);
  assert.equal(round.items.filter(item => item.source === 'historical').length, 3);
  assert.deepEqual(new Set(round.items.map(item => item.recordId)).size, 6);
  assert.ok(round.items.every(item => [...fresh, ...older].some(record => record.id === item.recordId)));
  assert.equal(store.getReviewOverview(at).newCount, 7);
}));

test('a new unreviewed record that is also due appears only once', () => withStore(open => {
  const store = open();
  const session = store.startLearningSession('session-1', at);
  const record = save(store, 'both', { sessionId: session.id });
  store.recordAttempt(record.id, 'recall', 'missed', '2026-11-01T10:00:00.000Z');
  store.endLearningSession(session.id, at);
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-both', at });
  assert.deepEqual(round.items.map(item => [item.recordId, item.source]), [[record.id, 'new']]);
}));

test('full round persists the whole queue, pages without losing items, and resumes after a new session', () => withStore(open => {
  const store = open();
  const session = store.startLearningSession('session-1', '2026-11-02T09:00:00.000Z');
  Array.from({ length: 8 }, (_, i) => save(store, `fresh-${i}`, { sessionId: session.id }));
  store.endLearningSession(session.id, '2026-11-02T09:30:00.000Z');
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-full', at });
  assert.equal(round.total, 8);
  const page1 = store.getReviewRound(round.roundId, 0, 3);
  assert.equal(page1.items.length, 3);
  assert.equal(page1.nextCursor, 3);
  store.close();
  const reopened = open();
  reopened.startLearningSession('session-2', '2026-11-04T09:00:00.000Z');
  const resumed = reopened.startReviewRound({ mode: 'partial', requestId: 'round-retry', at: '2026-11-04T09:00:00.000Z' });
  assert.equal(resumed.roundId, round.roundId);
  const page2 = reopened.getReviewRound(round.roundId, page1.nextCursor, 10);
  assert.equal(page2.items.length, 5);
  assert.equal(page2.nextCursor, null);
  assert.equal(new Set([...page1.items, ...page2.items].map(item => item.recordId)).size, 8);
}));

test('legacy records use their saved example and do not invent original context', () => withStore(open => {
  const store = open();
  const record = save(store, 'legacy');
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-legacy', at });
  assert.equal(round.items[0].recordId, record.id);
  assert.equal(round.items[0].context, sample.example);
  assert.equal(round.items[0].contextIncomplete, true);
}));

test('independent review passes once and schedules recall seven days later', () => withStore(open => {
  const store = open();
  const record = save(store, 'independent');
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-independent', at });
  const result = store.recordReviewAnswer({ roundId: round.roundId, itemId: round.items[0].id,
    requestId: 'answer-1', outcome: 'independent', spokenExpression: 'I want to go home.', at });
  assert.equal(result.passed, 1);
  assert.equal(result.remaining, 0);
  assert.equal(store.getRecord(record.id).recallDueAt, '2026-11-10T10:00:00.000Z');
  assert.equal(store.getRecord(record.id).lastRecallOutcome, 'independent');
}));

test('failed answer then later success passes with prompted scheduling and preserves both attempts', () => withStore(open => {
  const store = open();
  const record = save(store, 'retry');
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-retry', at });
  const input = { roundId: round.roundId, itemId: round.items[0].id, at };
  const first = store.recordReviewAnswer({ ...input, requestId: 'answer-wrong', outcome: 'missed', spokenExpression: 'I go home.' });
  assert.equal(first.retry, 1);
  assert.equal(first.passed, 0);
  const second = store.recordReviewAnswer({ ...input, requestId: 'answer-right', outcome: 'independent', spokenExpression: 'I want to go home.' });
  assert.equal(second.passed, 1);
  assert.equal(store.getRecord(record.id).recallDueAt, '2026-11-06T10:00:00.000Z');
  assert.equal(store.getRecord(record.id).lastRecallOutcome, 'prompted');
  assert.deepEqual(store.listReviewAttempts(round.roundId).map(item => item.outcome), ['missed', 'independent']);
}));

test('repeated answer request does not create another attempt', () => withStore(open => {
  const store = open();
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-once', at });
  const record = save(store, 'once');
  // A new record is not part of a round already created.
  assert.equal(round.total, 0);
  store.stopReviewRound(round.roundId, at);
  const next = store.startReviewRound({ mode: 'full', requestId: 'round-once-2', at });
  const input = { roundId: next.roundId, itemId: next.items[0].id,
    requestId: 'answer-once', outcome: 'independent', spokenExpression: 'I want to go home.', at };
  store.recordReviewAnswer(input);
  store.recordReviewAnswer(input);
  assert.equal(store.listReviewAttempts(next.roundId).length, 1);
  assert.equal(store.getRecord(record.id).lastRecallOutcome, 'independent');
}));

test('stopping a round leaves unstarted records pending and schedules misses for tomorrow', () => withStore(open => {
  const store = open();
  const records = [save(store, 'one'), save(store, 'two'), save(store, 'three')];
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-stop', at });
  store.recordReviewAnswer({ roundId: round.roundId, itemId: round.items[0].id,
    requestId: 'answer-pass', outcome: 'independent', spokenExpression: 'correct', at });
  store.recordReviewAnswer({ roundId: round.roundId, itemId: round.items[1].id,
    requestId: 'answer-miss', outcome: 'missed', spokenExpression: 'wrong', at });
  const progress = store.stopReviewRound(round.roundId, at);
  assert.deepEqual([progress.passed, progress.missed, progress.notStarted], [1, 1, 1]);
  assert.equal(store.getRecord(records[1].id).recallDueAt, '2026-11-04T10:00:00.000Z');
  assert.equal(store.getRecord(records[2].id).recallDueAt, null);
}));

test('time cap stops offering unstarted questions without marking them complete', () => withStore(open => {
  const store = open();
  save(store, 'first');
  save(store, 'second');
  const round = store.startReviewRound({ mode: 'full', requestId: 'round-cap', at });
  const page = store.getReviewRound(round.roundId, 0, 2, '2026-11-03T10:09:00.000Z');
  assert.equal(page.timeLimitReached, true);
  assert.equal(page.items.length, 0);
  const progress = store.stopReviewRound(round.roundId, '2026-11-03T10:09:00.000Z');
  assert.equal(progress.notStarted, 2);
  assert.equal(progress.passed, 0);
}));
