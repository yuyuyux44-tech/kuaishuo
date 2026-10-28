import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  usageRule: 'to 后接动词原形', example: 'I want to go home.'
};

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
