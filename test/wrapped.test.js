import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aggregateWrapped, avgDaysToClose, isMonth, monthLabel, monthOf, preferReplyQuote, recentMonths } from '../src/lib/wrapped.js';

const event = (overrides) => ({
  issueKey: 'LOOP-1',
  summary: 'CSV export',
  shippedAt: '2026-12-02T10:00:00.000Z',
  builders: ['ada'],
  customerNames: ['Grace Hopper'],
  status: 'sent',
  quote: null,
  ...overrides,
});

describe('aggregateWrapped', () => {
  const events = [
    event({ issueKey: 'LOOP-1', customerNames: ['Grace', 'Alan', 'Edsger'], builders: ['ada'], quote: { text: 'Need CSV', customerName: 'Grace' } }),
    event({ issueKey: 'LOOP-2', summary: 'Dark mode', customerNames: ['Alan', 'Linus'], builders: ['ada', 'bob'], shippedAt: '2026-12-05T10:00:00.000Z' }),
    event({ issueKey: 'LOOP-3', summary: 'SSO', customerNames: ['Margaret'], builders: ['bob'], shippedAt: '2026-12-09T10:00:00.000Z' }),
  ];

  it('counts features, distinct customers, and picks the most requested feature', () => {
    const recap = aggregateWrapped(events, '2026-12');
    assert.equal(recap.featuresShipped, 3);
    assert.equal(recap.customersReached, 5);
    assert.deepEqual(recap.topFeature, { issueKey: 'LOOP-1', summary: 'CSV export', customers: 3 });
    assert.deepEqual(recap.quote, { text: 'Need CSV', customerName: 'Grace' });
  });

  it('ranks builders by features, then customers, then account id', () => {
    const ranked = aggregateWrapped(events, '2026-12').builders;
    assert.deepEqual(ranked.map((b) => [b.accountId, b.featuresShipped, b.customersReached]), [['ada', 2, 5], ['bob', 2, 3]]);
  });

  it('merges a forced resend into one feature and ignores failed events', () => {
    const resend = event({ issueKey: 'LOOP-1', customerNames: ['grace', 'Newcomer'], shippedAt: '2026-12-03T10:00:00.000Z' });
    const failed = event({ issueKey: 'LOOP-9', status: 'failed', customerNames: [] });
    const recap = aggregateWrapped([events[0], resend, failed], '2026-12');
    assert.equal(recap.featuresShipped, 1);
    assert.equal(recap.topFeature.customers, 4);
  });

  it('breaks demand ties in favour of the more recent ship', () => {
    const tie = [event({ issueKey: 'LOOP-1' }), event({ issueKey: 'LOOP-2', shippedAt: '2026-12-08T10:00:00.000Z' })];
    assert.equal(aggregateWrapped(tie, '2026-12').topFeature.issueKey, 'LOOP-2');
  });

  it('returns an empty recap for a month with no events', () => {
    assert.deepEqual(aggregateWrapped([], '2026-12'), {
      month: '2026-12', featuresShipped: 0, customersReached: 0, accountsUnblocked: 0, customerNames: [], topFeature: null, builders: [], quote: null, avgDaysToClose: null,
    });
  });
});

describe('month helpers', () => {
  it('formats and validates months', () => {
    assert.equal(monthOf(new Date('2026-12-31T23:59:59Z')), '2026-12');
    assert.equal(monthLabel('2026-12'), 'December');
    assert.equal(isMonth('2026-12'), true);
    assert.equal(isMonth('2026-13'), false);
    assert.equal(isMonth('2026-1'), false);
    assert.equal(isMonth(undefined), false);
  });
});

describe('avgDaysToClose', () => {
  const dated = (overrides) =>
    event({ requestKeys: ['H-1', 'H-2'], requestedDates: ['2026-11-30T10:00:00.000Z', '2026-12-01T10:00:00.000Z'], ...overrides });

  it('averages whole days from request to ship', () => {
    // 2 days and 1 day -> 1.5 -> 2
    assert.equal(avgDaysToClose([dated()]), 2);
    assert.equal(aggregateWrapped([dated()], '2026-12').avgDaysToClose, 2);
  });

  it('tolerates old events without requestedDates, null dates and failed events', () => {
    assert.equal(avgDaysToClose([event({ requestKeys: ['H-1'] }), event({})]), null);
    assert.equal(avgDaysToClose([dated({ requestedDates: [null, '2026-12-02T10:00:00.000Z'] })]), 0);
    assert.equal(avgDaysToClose([dated({ status: 'failed' })]), null);
    assert.equal(avgDaysToClose([]), null);
  });

  it('counts a forced resend of the same request once, at its first ship', () => {
    const resend = dated({ shippedAt: '2026-12-20T10:00:00.000Z' });
    assert.equal(avgDaysToClose([dated(), resend]), 2);
  });
});

describe('preferReplyQuote / recentMonths', () => {
  it('prefers the newest reply, else a request quote, else null', () => {
    const replies = [{ text: 'Thanks!', customer: 'Ada' }, { text: 'old', customer: 'Bo' }];
    assert.deepEqual(preferReplyQuote({ text: 'req', customerName: 'Al' }, replies), { text: 'Thanks!', customerName: 'Ada', kind: 'reply' });
    assert.deepEqual(preferReplyQuote({ text: 'req', customerName: 'Al' }, []), { text: 'req', customerName: 'Al', kind: 'request' });
    assert.equal(preferReplyQuote(null, undefined), null);
  });

  it('lists months newest first across a year boundary', () => {
    assert.deepEqual(recentMonths(new Date('2026-01-15T00:00:00Z'), 3), ['2026-01', '2025-12', '2025-11']);
  });
});
