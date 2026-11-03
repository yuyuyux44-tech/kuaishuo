import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/learning-records.js';

function withDatabase(run) {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-coach-'));
  const stores = [];
  const open = path => { const store = openStore(path); stores.push(store); return store; };
  try { run(join(dir, 'records.sqlite'), open); }
  finally {
    for (const store of stores) { try { store.close(); } catch {} }
    rmSync(dir, { recursive: true, force: true });
  }
}

const sample = {
  kind: 'pattern', expression: 'want to + verb', meaning: '想要做某事',
  usageRule: 'to 后接动词原形', example: 'I want to go home.', source: 'manual'
};

test('a saved expression keeps its source session and original context after reopening', () => withDatabase((path, open) => {
  const first = open(path);
  const session = first.startLearningSession('session-start-1', '2026-11-03T08:00:00.000Z');
  const saved = first.createRecord({ ...sample, sessionId: session.id,
    topic: 'morning routine', originalContext: 'I wanted to explain my morning plans.' }, 'record-session-1');
  first.close();
  const reopened = open(path);
  assert.equal(reopened.getRecord(saved.id).sessionId, session.id);
  assert.equal(reopened.getRecord(saved.id).topic, 'morning routine');
  assert.equal(reopened.getRecord(saved.id).originalContext, 'I wanted to explain my morning plans.');
  reopened.close();
}));

test('retrying session start returns one session and closing it records the end', () => withDatabase((path, open) => {
  const store = open(path);
  const first = store.startLearningSession('session-start-1', '2026-11-03T08:00:00.000Z');
  assert.equal(store.startLearningSession('session-start-1', '2026-11-03T08:00:00.000Z').id, first.id);
  assert.equal(store.endLearningSession(first.id, '2026-11-03T08:30:00.000Z').endedAt, '2026-11-03T08:30:00.000Z');
  store.close();
}));

test('existing records remain readable without a session or context', () => withDatabase((path, open) => {
  const store = open(path);
  const saved = store.createRecord(sample, 'old-record');
  assert.equal(store.getRecord(saved.id).sessionId, null);
  assert.equal(store.getRecord(saved.id).originalContext, null);
  store.close();
}));

test('new unreviewed queue keeps session records until they are reviewed', () => withDatabase((path, open) => {
  const store = open(path);
  const session = store.startLearningSession('session-new', '2026-11-03T08:00:00.000Z');
  const saved = store.createRecord({ ...sample, sessionId: session.id }, 'new-record');
  store.createRecord(sample, 'legacy-record');
  store.endLearningSession(session.id, '2026-11-03T08:30:00.000Z');
  assert.deepEqual(store.listNewUnreviewed().map(item => item.id), [saved.id]);
  store.close();
}));

test('saved records expose their trusted source and fixed owner', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord({ ...sample, source: 'voice_explicit' }, 'request-source');
  assert.equal(record.source, 'voice_explicit');
  assert.equal(record.ownerId, 'owner');
  store.close();
}));

test('invalid or missing source is rejected without saving', () => withDatabase((path, open) => {
  const store = open(path);
  assert.throws(() => store.createRecord({ ...sample, source: undefined }, 'missing-source'), /source/i);
  assert.throws(() => store.createRecord({ ...sample, source: 'automatic' }, 'invalid-source'), /source/i);
  assert.equal(store.listRecords().length, 0);
  store.close();
}));

test('legacy usage due date migrates to recall without data loss', () => withDatabase((path, open) => {
  const legacy = new DatabaseSync(path);
  legacy.exec(`CREATE TABLE records (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
    expression TEXT NOT NULL, meaning TEXT NOT NULL, usage_rule TEXT NOT NULL,
    example TEXT NOT NULL, pronunciation_target TEXT, usage_due_at TEXT,
    pronunciation_due_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  legacy.prepare(`INSERT INTO records
    (id, request_id, kind, expression, meaning, usage_rule, example, usage_due_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('legacy-1', 'legacy-request', 'pattern', 'want to + verb', '想要做某事',
      'to 后接动词原形', 'I want to go home.', '2026-11-04T10:00:00.000Z',
      '2026-10-28T10:00:00.000Z', '2026-10-28T10:00:00.000Z');
  legacy.close();

  const store = open(path);
  const record = store.getRecord('legacy-1');
  assert.equal(record.expression, 'want to + verb');
  assert.equal(record.recallDueAt, '2026-11-04T10:00:00.000Z');
  store.close();
}));

test('a saved expression survives reopening the database', () => withDatabase((path, open) => {
  const first = open(path);
  const created = first.createRecord(sample, 'request-1');
  first.close();
  const second = open(path);
  assert.equal(second.getRecord(created.id).expression, sample.expression);
  assert.equal(second.getRecord(created.id).usageRule, sample.usageRule);
  second.close();
}));

test('retrying the same request does not duplicate a record', () => withDatabase((path, open) => {
  const store = open(path);
  const first = store.createRecord(sample, 'request-1');
  const retried = store.createRecord(sample, 'request-1');
  assert.equal(first.id, retried.id);
  assert.equal(store.listRecords().length, 1);
  store.close();
}));

test('the same expression can have a different meaning under a new request', () => withDatabase((path, open) => {
  const store = open(path);
  store.createRecord(sample, 'request-1');
  store.createRecord({ ...sample, meaning: '另一个用法' }, 'request-2');
  assert.equal(store.listRecords().length, 2);
  store.close();
}));

test('blank expression is rejected without saving', () => withDatabase((path, open) => {
  const store = open(path);
  assert.throws(() => store.createRecord({ ...sample, expression: '  ' }, 'request-1'), /expression/i);
  assert.equal(store.listRecords().length, 0);
  store.close();
}));

test('recall practice updates only recall state', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord({ ...sample, pronunciationTarget: 'want to → wanna' }, 'request-1');
  const updated = store.recordAttempt(record.id, 'recall', 'independent', '2026-10-28T10:00:00.000Z');
  assert.equal(updated.recallDueAt, '2026-11-04T10:00:00.000Z');
  assert.equal(updated.lastRecallOutcome, 'independent');
  assert.equal(updated.conversationDueAt, null);
  assert.equal(updated.lastConversationOutcome, null);
  assert.equal(updated.pronunciationDueAt, null);
  assert.equal(updated.lastPronunciationOutcome, null);
  store.close();
}));

test('conversation practice updates only conversation state', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord({ ...sample, pronunciationTarget: 'want to → wanna' }, 'request-1');
  const updated = store.recordAttempt(record.id, 'conversation', 'flexible', '2026-10-28T10:00:00.000Z');
  assert.equal(updated.conversationDueAt, '2026-11-11T10:00:00.000Z');
  assert.equal(updated.lastConversationOutcome, 'flexible');
  assert.equal(updated.recallDueAt, null);
  assert.equal(updated.lastRecallOutcome, null);
  assert.equal(updated.pronunciationDueAt, null);
  assert.equal(updated.lastPronunciationOutcome, null);
  store.close();
}));

test('unassessed attempt changes no due date or last assessed outcome', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord({ ...sample, pronunciationTarget: 'want to → wanna' }, 'request-1');
  store.recordAttempt(record.id, 'pronunciation', 'unassessed', '2026-10-28T10:00:00.000Z');
  const unchanged = store.getRecord(record.id);
  assert.equal(unchanged.pronunciationDueAt, null);
  assert.equal(unchanged.lastPronunciationOutcome, null);
  assert.equal(unchanged.recallDueAt, null);
  assert.equal(unchanged.lastRecallOutcome, null);
  assert.equal(unchanged.conversationDueAt, null);
  assert.equal(unchanged.lastConversationOutcome, null);
  store.close();
}));

test('due queue includes either learning stage', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord(sample, 'either-stage');
  store.recordAttempt(record.id, 'recall', 'independent', '2026-10-28T10:00:00.000Z');
  store.recordAttempt(record.id, 'conversation', 'missed', '2026-10-28T10:00:00.000Z');
  assert.deepEqual(store.listDue('2026-10-30T10:00:00.000Z', 5).map(item => item.id), [record.id]);
  store.close();
}));

test('due queue prioritizes the earliest dimension', () => withDatabase((path, open) => {
  const store = open(path);
  const later = store.createRecord({ ...sample, expression: 'later' }, 'later');
  const earlier = store.createRecord({ ...sample, expression: 'earlier' }, 'earlier');
  store.recordAttempt(later.id, 'recall', 'independent', '2026-10-28T10:00:00.000Z');
  store.recordAttempt(later.id, 'conversation', 'flexible', '2026-10-28T10:00:00.000Z');
  store.recordAttempt(earlier.id, 'recall', 'flexible', '2026-10-28T10:00:00.000Z');
  store.recordAttempt(earlier.id, 'conversation', 'prompted', '2026-10-28T10:00:00.000Z');
  assert.deepEqual(
    store.listDue('2026-11-12T10:00:00.000Z', 2).map(item => item.id),
    [earlier.id, later.id]
  );
  store.close();
}));

test('pronunciation due time participates in due queue ordering', () => withDatabase((path, open) => {
  const store = open(path);
  const conversationFirst = store.createRecord({ ...sample, expression: 'conversation first' }, 'conversation-first');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  const pronunciationFirst = store.createRecord(
    { ...sample, expression: 'pronunciation first', pronunciationTarget: 'want to → wanna' },
    'pronunciation-first'
  );
  for (const dimension of ['recall', 'conversation']) {
    store.recordAttempt(pronunciationFirst.id, dimension, 'flexible', '2026-10-28T10:00:00.000Z');
    store.recordAttempt(conversationFirst.id, dimension, 'prompted', '2026-10-28T10:00:00.000Z');
  }
  store.recordAttempt(pronunciationFirst.id, 'pronunciation', 'missed', '2026-10-28T10:00:00.000Z');
  assert.deepEqual(
    store.listDue('2026-11-12T10:00:00.000Z', 1).map(item => item.id),
    [pronunciationFirst.id]
  );
  store.close();
}));

test('practice history returns actual attempts with expression and outcome', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord(sample, 'history');
  store.recordAttempt(record.id, 'recall', 'independent', '2026-10-29T08:00:00.000Z');
  assert.deepEqual(store.listAttempts('2026-10-29T00:00:00.000Z').map(item => [item.expression, item.dimension, item.outcome]),
    [[record.expression, 'recall', 'independent']]);
  assert.equal(store.listAttempts('2026-10-30T00:00:00.000Z').length, 0);
  store.close();
}));

test('record revision proposal is read-only and confirmation is required for replacement', () => withDatabase((path, open) => {
  const store = open(path);
  const original = store.createRecord(sample, 'revision-original');
  const revision = { expression: 'want to do something', example: 'I want to learn English.',
    reason: 'More reusable pattern and natural example' };
  const proposal = store.proposeRecordRevision(original.id, revision);
  assert.equal(proposal.before.expression, sample.expression);
  assert.equal(proposal.after.expression, revision.expression);
  assert.equal(store.getRecord(original.id).expression, sample.expression);
  assert.throws(() => store.confirmRecordRevision(original.id, revision, 'revision-1'), /confirm/i);
  assert.equal(store.listRecordRevisions(original.id).length, 0);
  store.close();
}));

test('confirmed correction updates the same record and preserves its prior version', () => withDatabase((path, open) => {
  const store = open(path);
  const original = store.createRecord(sample, 'revision-original');
  const revision = { confirmed: true, expression: 'want to do something',
    example: 'I want to learn English.', reason: 'Natural example' };
  const updated = store.confirmRecordRevision(original.id, revision, 'revision-1');
  assert.equal(updated.id, original.id);
  assert.equal(updated.expression, revision.expression);
  assert.equal(store.listRecords().length, 1);
  const history = store.listRecordRevisions(original.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].before.expression, sample.expression);
  assert.equal(history[0].after.expression, revision.expression);
  store.confirmRecordRevision(original.id, revision, 'revision-1');
  assert.equal(store.listRecordRevisions(original.id).length, 1);
  store.close();
}));
