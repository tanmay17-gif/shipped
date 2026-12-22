import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeBoardMetrics } from '../src/lib/metrics.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const req = (key, customer, createdAt) => ({ key, customer, createdAt });

describe('computeBoardMetrics', () => {
  it('computes loop closed rate, waiting customers and wait days', () => {
    const metrics = computeBoardMetrics(
      [
        { shipped: true, requests: [req('H-1', 'Ada'), req('H-2', 'Bo'), req('H-3', 'Cy'), req('H-4', 'Di')], notifiedKeys: ['H-1', 'H-2', 'H-3'] },
        { shipped: false, requests: [req('H-5', 'Ed', '2026-12-05T13:00:00Z'), req('H-6', 'Flo', '2026-11-30T12:00:00Z')], notifiedKeys: [] },
        { shipped: false, requests: [req('H-7', 'ed', '2026-12-09T12:00:00Z')] },
      ],
      NOW,
    );
    assert.equal(metrics.loopClosedRate, 0.75);
    assert.equal(metrics.customersWaiting, 2); // Ed twice counts once, case-insensitively
    assert.equal(metrics.longestWaitDays, 10);
    assert.equal(metrics.avgDaysWaiting, 5); // (4 + 10 + 1) / 3
  });

  it('returns nulls when nothing shipped and nothing waits', () => {
    assert.deepEqual(computeBoardMetrics([], NOW), { loopClosedRate: null, customersWaiting: 0, avgDaysWaiting: null, longestWaitDays: null });
  });

  it('counts a customer as closed when any of their requests was notified', () => {
    const m = computeBoardMetrics([{ shipped: true, requests: [req('H-1', 'Ada'), req('H-2', 'Ada')], notifiedKeys: ['H-2'] }], NOW);
    assert.equal(m.loopClosedRate, 1);
  });

  it('ignores requests with unknown creation dates in wait times but still counts the customer', () => {
    const m = computeBoardMetrics([{ shipped: false, requests: [req('H-1', 'Ada', undefined)] }], NOW);
    assert.deepEqual([m.customersWaiting, m.avgDaysWaiting, m.longestWaitDays], [1, null, null]);
  });
});
