import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/learning-records.js';
import { createManualRecordInput, createRecordSaver } from '../public/save-record.js';

const sample = {
  kind: 'chunk', expression: 'a cup of coffee', meaning: '一杯咖啡',
  usageRule: '暂无', example: 'I had a cup of coffee.', source: 'manual'
};

test('manual source cannot be replaced by browser input', () => {
  const input = createManualRecordInput({ ...sample, source: 'voice_explicit' });
  assert.equal(input.source, 'manual');
  assert.equal(input.expression, sample.expression);
  assert.equal(input.example, sample.example);
});

test('retry after lost response reuses the save key and creates one record', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'save-record-'));
  const store = openStore(join(dir, 'records.sqlite'));
  let first = true;
  let keys = 0;
  const statuses = [];
  try {
    const saver = createRecordSaver({
      createKey: () => `key-${++keys}`,
      post: async (input, key) => {
        store.createRecord(input, key);
        if (first) { first = false; throw new Error('response lost'); }
      },
      refresh: async () => true,
      setStatus: value => statuses.push(value)
    });
    assert.equal(await saver.save(sample), false);
    assert.equal(await saver.save(sample), true);
    assert.equal(store.listRecords().length, 1);
    assert.equal(keys, 1);
    assert.match(statuses.at(-1), /已保存/);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('parallel clicks only send one save', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const saver = createRecordSaver({
    createKey: () => 'key-1', post: async () => { calls++; await gate; },
    refresh: async () => true, setStatus: () => {}
  });
  const first = saver.save(sample);
  const second = saver.save(sample);
  release();
  await Promise.all([first, second]);
  assert.equal(calls, 1);
});

test('save success followed by list failure does not show unqualified success', async () => {
  const statuses = [];
  const saver = createRecordSaver({
    createKey: () => 'key-1', post: async () => {},
    refresh: async () => false, setStatus: value => statuses.push(value)
  });
  assert.equal(await saver.save(sample), true);
  assert.match(statuses.at(-1), /读取失败/);
  assert.doesNotMatch(statuses.at(-1), /^已保存。$/);
});
