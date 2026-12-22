import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toBoard, toIssueDemand, toPreview, toSetup, toShipResult, toWrapped } from '../src/lib/view-models.js';
import { sanitizeSettingsPatch } from '../src/lib/ledger.js';

describe('toIssueDemand', () => {
  const base = {
    issueKey: 'LOOP-7',
    summary: 'Dark mode',
    customers: [{ key: 'HELP-1', summary: 's', customerName: 'Ada', requestedAt: '2026-11-04' }],
    shipped: false,
    lastEvent: null,
  };
  it('maps customers to requests', () => {
    assert.deepEqual(toIssueDemand(base), {
      demo: false,
      reactions: [],
      issueKey: 'LOOP-7',
      summary: 'Dark mode',
      count: 1,
      requests: [{ requestKey: 'HELP-1', customerName: 'Ada', requestedOn: '2026-11-04', summary: 's', optedOut: false, daysWaited: 0 }],
      accounts: [],
      individuals: 1,
      routes: null,
      ready: false,
      shipped: null,
    });
  });
  it('reports shipped only with lock and event', () => {
    const event = { shippedAt: 'T', customersNotified: 2 };
    assert.deepEqual(toIssueDemand({ ...base, shipped: true, lastEvent: event }).shipped, { shippedAt: 'T', customersNotified: 2 });
    assert.equal(toIssueDemand({ ...base, shipped: true }).shipped, null);
    assert.equal(toIssueDemand({ ...base, lastEvent: event }).shipped, null);
  });
});

describe('toPreview', () => {
  it('returns message and customerName, nulls when empty', () => {
    assert.deepEqual(toPreview({ message: 'Hi', customerName: 'Ada', customerCount: 1 }), { demo: false, message: 'Hi', customerName: 'Ada' });
    assert.deepEqual(toPreview({ message: null }, true), { demo: true, message: null, customerName: null });
  });
});

describe('toShipResult', () => {
  it('maps skipped', () => {
    assert.deepEqual(toShipResult({ status: 'skipped', reason: 'already-shipped' }), {
      demo: false, status: 'skipped', reason: 'already-shipped', customersNotified: 0, results: [], routes: null,
    });
  });
  it('maps a sent run', () => {
    const results = [{ requestKey: 'HELP-1', customerName: 'Ada', status: 'sent' }];
    assert.deepEqual(toShipResult({ status: 'sent', event: { customersNotified: 1 }, results }), {
      demo: false, status: 'sent', customersNotified: 1, results, routes: null,
    });
  });
});

describe('toBoard', () => {
  it('maps status categories, sorts by customers, renames unlinked fields', () => {
    const ranked = [
      { issueKey: 'A-1', summary: 'a', statusCategory: 'new', customerCount: 1 },
      { issueKey: 'A-2', summary: 'b', statusCategory: 'indeterminate', customerCount: 3 },
      { issueKey: 'A-3', summary: 'c', statusCategory: 'done', customerCount: 2 },
      { issueKey: 'A-4', summary: 'd', statusCategory: undefined, customerCount: 0 },
    ];
    const board = toBoard(ranked, [{ key: 'H-1', summary: 's', reporter: 'Bo', createdAt: 'T', description: 'x' }], { loopClosedRate: 0.5, customersWaiting: 4, avgDaysWaiting: 3, longestWaitDays: 9 });
    assert.equal(board.demo, false);
    assert.deepEqual(board.metrics, { loopClosedRate: 0.5, customersWaiting: 4, avgDaysWaiting: 3, longestWaitDays: 9 });
    assert.deepEqual(board.features.map((f) => [f.issueKey, f.status, f.customers]), [
      ['A-2', 'inprogress', 3], ['A-3', 'shipped', 2], ['A-1', 'todo', 1], ['A-4', 'todo', 0],
    ]);
    assert.deepEqual(board.unlinked, [{ requestKey: 'H-1', summary: 's', customerName: 'Bo', createdAt: 'T', suggestion: null }]);
  });
});

describe('toWrapped', () => {
  const snap = {
    month: '2026-12', monthLabel: 'December', featuresShipped: 2, customersReached: 3, customerNames: ['A', 'B', 'C'],
    topFeature: { issueKey: 'X-1', summary: 'Top', customers: 2 },
    builders: [{ accountId: 'a', displayName: 'Dev One', featuresShipped: 2, customersReached: 3 }, { accountId: 'b', featuresShipped: 1 }],
    quote: { text: 'pls', customerName: 'A' }, companyName: 'Co', generatedAt: 'T',
  };
  it('maps the snapshot', () => {
    assert.deepEqual(toWrapped(snap), {
      demo: false,
      month: '2026-12', monthLabel: 'December', featuresShipped: 2, customersReached: 3, accountsUnblocked: 0, customerNames: ['A', 'B', 'C'],
      topFeature: { summary: 'Top', customers: 2 },
      builders: [{ name: 'Dev One', count: 2 }, { name: 'Teammate', count: 1 }],
      quote: { text: 'pls', customer: 'A', kind: 'request' },
      metrics: { avgDaysToClose: null },
    });
  });
  it('passes reply quotes and avgDaysToClose through', () => {
    const out = toWrapped({ ...snap, quote: { text: 'Love it', customerName: 'A', kind: 'reply' }, avgDaysToClose: 5 }, true);
    assert.deepEqual(out.quote, { text: 'Love it', customer: 'A', kind: 'reply' });
    assert.equal(out.metrics.avgDaysToClose, 5);
    assert.equal(out.demo, true);
  });
  it('handles empty months', () => {
    const out = toWrapped({ ...snap, topFeature: null, quote: null, builders: [] });
    assert.equal(out.topFeature, null);
    assert.equal(out.quote, null);
    assert.deepEqual(out.builders, []);
  });
});

describe('sanitizeSettingsPatch companyName', () => {
  it('trims and caps at 80 chars', () => {
    assert.equal(sanitizeSettingsPatch({ companyName: '  Acme  ' }).companyName, 'Acme');
    assert.equal(sanitizeSettingsPatch({ companyName: 'x'.repeat(100) }).companyName.length, 80);
  });
});

describe('toSetup / toSettings', () => {
  const settings = { devProjectKey: 'LOOP', jsmProjectKey: 'HELP', companyName: '', messageTemplate: 'm', thankTemplate: 't', useLlm: false, demoMode: false };
  it('maps projects and hides internal flags', () => {
    const out = toSetup(settings, [{ key: 'LOOP', name: 'Loopwise', projectTypeKey: 'software', id: '1' }]);
    assert.deepEqual(out.projects, [{ key: 'LOOP', name: 'Loopwise', type: 'software' }]);
    assert.equal('useLlm' in out.settings, false);
    assert.deepEqual([out.configured, out.demo], [true, false]);
  });
  it('is configured in demo mode or with both keys', () => {
    assert.equal(toSetup({ ...settings, jsmProjectKey: '' }, []).configured, false);
    assert.deepEqual([toSetup({ ...settings, jsmProjectKey: '', demoMode: true }, []).configured, toSetup({ ...settings, demoMode: true }, []).demo], [true, true]);
  });
});
