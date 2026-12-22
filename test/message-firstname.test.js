import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { firstName } from '../src/lib/message.js';

describe('firstName', () => {
  it('uses the first word of a real name', () => assert.equal(firstName('Maya Okafor'), 'Maya'));
  it('falls back to "there" when the name is an email address', () =>
    assert.equal(firstName('maya+customer@example.com'), 'there'));
  it('falls back to "there" when empty', () => assert.equal(firstName(''), 'there'));
});
