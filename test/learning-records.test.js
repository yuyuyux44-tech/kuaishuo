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

test('reviewing usage does not mark pronunciation as mastered', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord({ ...sample, pronunciationTarget: 'want to → wanna' }, 'request-1');
  store.recordAttempt(record.id, 'usage', 'independent', '2026-10-28T10:00:00.000Z');
  assert.equal(store.getRecord(record.id).usageDueAt, '2026-11-04T10:00:00.000Z');
  assert.equal(store.getRecord(record.id).pronunciationDueAt, null);
  assert.equal(store.getRecord(record.id).pronunciationTarget, 'want to → wanna');
  store.close();
}));

test('late review is still due and can be rescheduled from actual attempt', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord(sample, 'request-1');
  store.recordAttempt(record.id, 'usage', 'missed', '2026-10-28T10:00:00.000Z');
  assert.equal(store.listDue('2026-11-05T10:00:00.000Z', 5).length, 1);
  store.recordAttempt(record.id, 'usage', 'prompted', '2026-11-05T10:00:00.000Z');
  assert.equal(store.getRecord(record.id).usageDueAt, '2026-11-08T10:00:00.000Z');
  store.close();
}));

test('unassessed pronunciation leaves its review state unchanged', () => withDatabase((path, open) => {
  const store = open(path);
  const record = store.createRecord({ ...sample, pronunciationTarget: 'want to → wanna' }, 'request-1');
  store.recordAttempt(record.id, 'pronunciation', 'unassessed', '2026-10-28T10:00:00.000Z');
  assert.equal(store.getRecord(record.id).pronunciationDueAt, null);
  store.close();
}));
