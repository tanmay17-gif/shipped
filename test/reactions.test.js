import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateReaction, replyText } from '../src/lib/reactions.js';
import { run as onComment } from '../src/reply-trigger.js';
import { createFakeStore } from './fakes.js';
import { createLedger } from '../src/lib/ledger.js';

const reporter = { accountId: 'cust-1', displayName: 'Grace Hopper' };
const base = {
  jsmProjectKey: 'HELP',
  requestKey: 'HELP-3',
  isPublic: true,
  reporter,
  comment: { id: '10', author: { accountId: 'cust-1' }, created: '2026-12-11T09:00:00.000+0000', body: 'Love it!' },
  shippedFeatures: [{ featureKey: 'LOOP-7', shippedAt: '2026-12-10T10:00:00.000Z' }],
};

describe('evaluateReaction', () => {
  it('stores a public reply from the reporter after the ship', () => {
    assert.deepEqual(evaluateReaction(base).reaction, {
      featureKey: 'LOOP-7', requestKey: 'HELP-3', customer: 'Grace Hopper', text: 'Love it!', at: '2026-12-11T09:00:00.000Z',
    });
  });

  it('applies each rule', () => {
    assert.equal(evaluateReaction({ ...base, requestKey: 'LOOP-3' }).ignored, 'other-project');
    assert.equal(evaluateReaction({ ...base, isPublic: false }).ignored, 'not-public');
    assert.equal(evaluateReaction({ ...base, comment: { ...base.comment, author: { accountId: 'agent' } } }).ignored, 'not-reporter');
    assert.equal(evaluateReaction({ ...base, shippedFeatures: [] }).ignored, 'no-shipped-feature');
    assert.equal(evaluateReaction({ ...base, comment: { ...base.comment, created: '2026-12-09T09:00:00.000Z' } }).ignored, 'before-ship');
  });

  it('picks the latest feature that shipped before the comment', () => {
    const shippedFeatures = [
      { featureKey: 'LOOP-1', shippedAt: '2026-12-01T00:00:00.000Z' },
      { featureKey: 'LOOP-2', shippedAt: '2026-12-05T00:00:00.000Z' },
      { featureKey: 'LOOP-9', shippedAt: '2026-12-20T00:00:00.000Z' },
    ];
    assert.equal(evaluateReaction({ ...base, shippedFeatures }).reaction.featureKey, 'LOOP-2');
  });
});

describe('replyText', () => {
  it('flattens ADF, collapses whitespace and caps at 280 chars', () => {
    const adf = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi   there' }] }] };
    assert.equal(replyText(adf), 'Hi   there'.replace(/\s+/g, ' '));
    const long = replyText('x'.repeat(500));
    assert.equal(long.length, 280);
    assert.ok(long.endsWith('\u2026'));
  });
});

describe('on-comment-added trigger', () => {
  const setup = ({ shipped = true, reporterId = 'cust-1' } = {}) => {
    const store = createFakeStore();
    store.data.set('settings', { devProjectKey: 'LOOP', jsmProjectKey: 'HELP' });
    const ledger = createLedger(store);
    const lookups = [];
    const deps = {
      ledger,
      jira: {
        getIssue: async () => ({
          fields: { reporter: { accountId: reporterId, displayName: 'Grace Hopper' }, issuelinks: [{ inwardIssue: { key: 'LOOP-7' } }, { inwardIssue: { key: 'OTHER-1' } }] },
        }),
      },
      jsm: { getRequestComment: async (key, id) => (lookups.push([key, id]), { public: true }) },
    };
    return { deps, ledger, lookups, ready: async () => {
      if (!shipped) return;
      await ledger.claimShipLock('LOOP-7');
      await ledger.saveShipEvent({ issueKey: 'LOOP-7', shippedAt: '2026-12-10T10:00:00.000Z', status: 'sent', month: '2026-12' });
    } };
  };
  const event = (extra = {}) => ({ issue: { key: 'HELP-3' }, comment: { id: '10', author: { accountId: 'cust-1' }, created: '2026-12-11T09:00:00.000Z', body: 'Thanks so much', ...extra } });

  it('fetches publicness from JSM when the payload lacks it, and stores the reaction', async () => {
    const t = setup();
    await t.ready();
    const result = await onComment(event(), {}, t.deps);
    assert.equal(result.status, 'stored');
    assert.deepEqual(t.lookups, [['HELP-3', '10']]);
    assert.equal((await t.ledger.listReactions('2026-12'))[0].featureKey, 'LOOP-7');
    assert.equal((await onComment(event(), {}, t.deps)).reason, 'duplicate');
    assert.equal((await t.ledger.listReactions('2026-12')).length, 1);
  });

  it('uses jsdPublic from the payload without calling JSM, and ignores internal notes', async () => {
    const t = setup();
    await t.ready();
    assert.equal((await onComment(event({ jsdPublic: false }), {}, t.deps)).reason, 'not-public');
    assert.deepEqual(t.lookups, []);
  });

  it('ignores replies on unshipped features, other authors and other projects', async () => {
    const unshipped = setup({ shipped: false });
    await unshipped.ready();
    assert.equal((await onComment(event({ jsdPublic: true }), {}, unshipped.deps)).reason, 'no-shipped-feature');
    const other = setup({ reporterId: 'someone-else' });
    await other.ready();
    assert.equal((await onComment(event({ jsdPublic: true }), {}, other.deps)).reason, 'not-reporter');
    assert.equal((await onComment({ ...event(), issue: { key: 'LOOP-9' } }, {}, other.deps)).reason, 'other-project');
  });

  it('keeps the newest 50 reactions per month, newest first', async () => {
    const { ledger } = setup();
    for (let i = 0; i < 55; i += 1) {
      await ledger.addReaction({ featureKey: 'LOOP-7', requestKey: 'HELP-3', customer: 'G', text: `r${i}`, at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() });
    }
    const list = await ledger.listReactions('2026-12');
    assert.equal(list.length, 50);
    assert.equal(list[0].text, 'r54');
  });
});
