import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMalawiContactPhone } from './phone';

test('normalizes local and international Malawi numbers', () => {
  assert.equal(normalizeMalawiContactPhone('099 123 4567'), '+265991234567');
  assert.equal(normalizeMalawiContactPhone('+265 (99) 123-4567'), '+265991234567');
  assert.equal(normalizeMalawiContactPhone('265991234567'), '+265991234567');
});

test('allows an empty contact number but rejects malformed numbers', () => {
  assert.equal(normalizeMalawiContactPhone('  '), null);
  assert.equal(normalizeMalawiContactPhone('12345'), null);
  assert.equal(normalizeMalawiContactPhone('+254 712 345 678'), null);
});
