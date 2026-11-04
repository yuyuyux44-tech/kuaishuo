import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlugin } from '../scripts/validate-plugin.js';

test('validator accepts the complete speaking chunks plugin package', () => {
  const result = validatePlugin(new URL('../plugin/speaking-chunks/', import.meta.url));
  assert.equal(result.name, 'speaking-chunks');
  assert.equal(result.version, '0.2.1');
  assert.ok(result.files.includes('skills/speaking-coach/SKILL.md'));
  assert.ok(result.files.includes('assets/kuaikuai.png'));
});
