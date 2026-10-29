import test from 'node:test';
import assert from 'node:assert/strict';
import { filterRecords } from './filter-records.mjs';

const sample = [
  { expression: 'a cup of coffee', meaning: '一杯咖啡', example: 'I had coffee.', type: '词块', state: '独立表达' },
  { expression: 'actually', meaning: '实际上', example: 'Actually, no.', type: '陌生单词', state: '未复习' },
  { expression: "I'm not sure", meaning: '我不确定', example: 'I am not sure.', type: '固定表达', state: '需要提示' }
];

test('searches expression, Chinese meaning, and example without case sensitivity', () => {
  assert.deepEqual(filterRecords(sample, { query: 'COFFEE' }).map(item => item.expression), ['a cup of coffee']);
  assert.deepEqual(filterRecords(sample, { query: '实际' }).map(item => item.expression), ['actually']);
});

test('combines query, content type, and learning state filters', () => {
  assert.deepEqual(
    filterRecords(sample, { query: '不', type: '固定表达', state: '需要提示' }).map(item => item.expression),
    ["I'm not sure"]
  );
  assert.deepEqual(filterRecords(sample, { query: 'coffee', type: '陌生单词' }), []);
});

test('treats omitted and all-value filters as no restriction', () => {
  assert.equal(filterRecords(sample, {}).length, 3);
  assert.equal(filterRecords(sample, { type: '全部类型', state: '全部状态' }).length, 3);
});
