import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCode } from '../src/code.ts';

describe('normalizeCode', () => {
  it('upper-cases and trims valid codes', () => {
    assert.equal(normalizeCode('SAVE10'), 'SAVE10');
    assert.equal(normalizeCode('save10'), 'SAVE10');
    assert.equal(normalizeCode('  Spring-2026 '), 'SPRING-2026');
  });

  it('accepts the length limits of 3 and 32', () => {
    assert.equal(normalizeCode('abc'), 'ABC');
    assert.equal(normalizeCode('A'.repeat(32)), 'A'.repeat(32));
  });

  it('rejects codes that are too short or too long', () => {
    assert.equal(normalizeCode('AB'), null);
    assert.equal(normalizeCode('A'.repeat(33)), null);
  });

  it('rejects characters outside letters, digits and hyphens', () => {
    for (const code of ['SAVE 10', 'SAVE_10', 'SAVE10!', 'SAVÉ10', 'saveß', 'SAVE.10']) {
      assert.equal(normalizeCode(code), null, `expected ${code} to be rejected`);
    }
  });

  it('rejects codes starting or ending with a hyphen', () => {
    assert.equal(normalizeCode('-SAVE10'), null);
    assert.equal(normalizeCode('SAVE10-'), null);
  });

  it('rejects non-strings', () => {
    assert.equal(normalizeCode(10), null);
    assert.equal(normalizeCode(null), null);
    assert.equal(normalizeCode(undefined), null);
  });
});
