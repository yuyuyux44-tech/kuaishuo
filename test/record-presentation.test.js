import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceLabel, practiceStateLabel } from '../public/record-presentation.js';

test('source labels explain how a record entered the notebook', () => {
  assert.equal(sourceLabel('manual'), '手动添加');
  assert.equal(sourceLabel('voice_explicit'), '对话中主动保存');
  assert.equal(sourceLabel('voice_suggested'), '对话建议后保存');
  assert.equal(sourceLabel('unexpected'), '来源未知');
});

test('practice labels distinguish unpracticed and assessed outcomes', () => {
  assert.equal(practiceStateLabel(null, null), '尚未练习');
  assert.equal(
    practiceStateLabel(null, '2026-11-04T10:00:00.000Z'),
    '历史结果未记录 · 下次 2026-11-04'
  );
  assert.equal(practiceStateLabel('missed', '2026-10-29T10:00:00.000Z'), '未说出 · 下次 2026-10-29');
  assert.equal(practiceStateLabel('prompted', '2026-10-31T10:00:00.000Z'), '提示后说出 · 下次 2026-10-31');
  assert.equal(practiceStateLabel('independent', '2026-11-04T10:00:00.000Z'), '独立说出 · 下次 2026-11-04');
  assert.equal(practiceStateLabel('flexible', '2026-11-11T10:00:00.000Z'), '能在新情境使用 · 下次 2026-11-11');
  assert.equal(practiceStateLabel('unexpected', null), '状态未知');
});

test('prototype property names render as unknown enum values', () => {
  assert.equal(sourceLabel('constructor'), '来源未知');
  assert.equal(sourceLabel('toString'), '来源未知');
  assert.equal(practiceStateLabel('__proto__', '2026-11-04T10:00:00.000Z'), '状态未知');
});
