import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDueAt } from '../src/review-schedule.js';

const at = '2026-10-28T10:00:00.000Z';
const cases = [
  ['missed', '2026-10-29T10:00:00.000Z'],
  ['prompted', '2026-10-31T10:00:00.000Z'],
  ['independent', '2026-11-04T10:00:00.000Z'],
  ['flexible', '2026-11-11T10:00:00.000Z']
];
for (const [outcome, expected] of cases) {
  test(`${outcome} schedules from the actual practice time`, () => {
    assert.equal(nextDueAt(outcome, at), expected);
  });
}

test('unassessed does not claim a new due date', () => {
  assert.equal(nextDueAt('unassessed', at), null);
});
