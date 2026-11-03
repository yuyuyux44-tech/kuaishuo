import test from 'node:test';
import assert from 'node:assert/strict';
import { applyExamplePlaceholders, recordsInRange, learningState, recordsForState, reviewOverviewLabel, revisionHistoryLine } from '../public/notebook-view.js';

test('each manual type has a distinct expression example without replacing typed values', () => {
  const fields = Object.fromEntries(['expression', 'meaning', 'example', 'usageRule', 'pronunciationTarget']
    .map(name => [name, { value: '', placeholder: '' }]));
  fields.expression.value = 'my own expression';
  const examples = ['chunk', 'pattern', 'word'].map(kind => {
    applyExamplePlaceholders(fields, kind);
    return fields.expression.placeholder;
  });
  assert.deepEqual(examples, ['figure out', 'help somebody do something', 'reinforce']);
  assert.equal(fields.expression.value, 'my own expression');
  assert.equal(fields.example.placeholder, 'Daily practice reinforces my confidence.');
});

test('study range includes records added or practiced within it', () => {
  const now = new Date('2026-10-30T12:00:00.000Z');
  const records = [
    { id: 'new', createdAt: '2026-10-29T12:00:00.000Z' },
    { id: 'practiced', createdAt: '2026-09-01T12:00:00.000Z' },
    { id: 'old', createdAt: '2026-09-01T12:00:00.000Z' }
  ];
  const attempts = [{ recordId: 'practiced', attemptedAt: '2026-10-28T12:00:00.000Z' }];
  assert.deepEqual(recordsInRange(records, attempts, '7', now).map(record => record.id), ['new', 'practiced']);
  assert.equal(recordsInRange(records, attempts, 'all', now).length, 3);
});

test('clickable status list contains exactly the records counted for that status', () => {
  const now = new Date('2026-10-30T12:00:00.000Z');
  const due = { id: 'due', recallDueAt: null, conversationDueAt: null };
  const prompted = { id: 'hint', recallDueAt: '2026-11-01T00:00:00.000Z', conversationDueAt: '2026-11-01T00:00:00.000Z', lastRecallOutcome: 'independent', lastConversationOutcome: 'prompted' };
  const independent = { id: 'good', recallDueAt: '2026-11-01T00:00:00.000Z', conversationDueAt: '2026-11-01T00:00:00.000Z', lastRecallOutcome: 'independent', lastConversationOutcome: 'independent' };
  const flexible = { id: 'flex', recallDueAt: '2026-11-01T00:00:00.000Z', conversationDueAt: '2026-11-01T00:00:00.000Z', lastRecallOutcome: 'independent', lastConversationOutcome: 'flexible' };
  assert.equal(learningState(due, now), 'due');
  assert.deepEqual(recordsForState([due, prompted, independent, flexible], 'due', now).map(record => record.id), ['due']);
  assert.deepEqual(recordsForState([due, prompted, independent, flexible], 'prompted', now).map(record => record.id), ['hint']);
  assert.deepEqual(recordsForState([due, prompted, independent, flexible], 'independent', now).map(record => record.id), ['good']);
  assert.deepEqual(recordsForState([due, prompted, independent, flexible], 'flexible', now).map(record => record.id), ['flex']);
});

test('notebook review status follows recall schedule without treating unassessed voice dimensions as due', () => {
  const now = new Date('2026-11-03T10:00:00.000Z');
  assert.equal(learningState({ recallDueAt: '2026-11-10T10:00:00.000Z',
    conversationDueAt: null, pronunciationTarget: 'linking', pronunciationDueAt: null,
    lastRecallOutcome: 'independent' }, now), 'independent');
  assert.equal(learningState({ sessionId: 'session-1', initialReviewCompletedAt: null,
    recallDueAt: null }, now), 'due');
});

test('notebook shows waiting and unfinished-round counts from the backend', () => {
  assert.equal(reviewOverviewLabel({ newCount: 7, historicalDueCount: 3,
    unfinishedRound: { roundId: 'round-1' } }, { passed: 2, total: 6 }),
  '新学待复习 7 · 历史到期 3 · 本轮已完成 2/6');
});

test('record revision history describes the former expression and reason', () => {
  assert.equal(revisionHistoryLine({ before: { expression: 'content creation' },
    after: { expression: 'create content' }, reason: '口语更自然', changedAt: '2026-11-03T10:00:00.000Z' }),
  'content creation → create content · 口语更自然');
});
