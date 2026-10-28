import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/learning-records.js';

function withDatabase(run) {
  const dir = mkdtempSync(join(tmpdir(), 'speaking-coach-'));
  try { run(join(dir, 'records.sqlite')); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

const sample = {
  kind: 'pattern', expression: 'want to + verb', meaning: '想要做某事',
  usageRule: 'to 后接动词原形', example: 'I want to go home.'
};

test('a saved expression survives reopening the database', () => withDatabase(path => {
  const first = openStore(path);
  const created = first.createRecord(sample, 'request-1');
  first.close();
  const second = openStore(path);
  assert.equal(second.getRecord(created.id).expression, sample.expression);
  assert.equal(second.getRecord(created.id).usageRule, sample.usageRule);
  second.close();
}));

test('retrying the same request does not duplicate a record', () => withDatabase(path => {
  const store = openStore(path);
  const first = store.createRecord(sample, 'request-1');
  const retried = store.createRecord(sample, 'request-1');
  assert.equal(first.id, retried.id);
  assert.equal(store.listRecords().length, 1);
  store.close();
}));

test('the same expression can have a different meaning under a new request', () => withDatabase(path => {
  const store = openStore(path);
  store.createRecord(sample, 'request-1');
  store.createRecord({ ...sample, meaning: '另一个用法' }, 'request-2');
  assert.equal(store.listRecords().length, 2);
  store.close();
}));

test('blank expression is rejected without saving', () => withDatabase(path => {
  const store = openStore(path);
  assert.throws(() => store.createRecord({ ...sample, expression: '  ' }, 'request-1'), /expression/i);
  assert.equal(store.listRecords().length, 0);
  store.close();
}));
