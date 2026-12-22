import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDemo } from '../src/lib/demo-data.js';
import { createLedger } from '../src/lib/ledger.js';
import { demandBoard, getSetup, issueDemand, preview, ship, wrapped } from '../src/service.js';
import { createBroadcastDeps, createFakeStore } from './fakes.js';

const NOW = new Date('2026-12-10T10:00:00Z');

/** Deps whose real collaborators fail the test if touched. */
function demoDeps(demoMode = true) {
  const store = createFakeStore();
  const ledger = createLedger(store);
  const forbidden = new Proxy({}, { get: (_t, name) => () => assert.fail(`real call: ${String(name)}`) });
  const writes = [];
  const originalSet = store.set;
  store.set = async (...args) => (writes.push(args[0]), originalSet(...args));
  const ready = demoMode ? ledger.saveSettings({ demoMode: true }).then(() => writes.splice(0)) : Promise.resolve();
  return { deps: { ledger, jira: forbidden, jsm: forbidden, now: () => NOW }, writes, ready };
}

describe('demo mode', () => {
  it('serves the top demo feature for any issue key, echoing the key', async () => {
    const { deps, ready } = demoDeps();
    await ready;
    const out = await issueDemand('ZZZ-999', deps);
    assert.equal(out.demo, true);
    assert.equal(out.issueKey, 'ZZZ-999');
    assert.equal(out.shipped, null);
    assert.ok(out.count >= 6 && out.requests.length === out.count);
    assert.ok(out.summary.length > 60, 'top feature has the long name');
    assert.equal(out.reactions.length, 3);
    assert.deepEqual(Object.keys(out.reactions[0]).sort(), ['at', 'customer', 'text']);
  });

  it('previews with the customer words and the demo company', async () => {
    const { deps, ready } = demoDeps();
    await ready;
    const out = await preview('LOOP-1', deps);
    assert.equal(out.demo, true);
    assert.match(out.message, /you asked us: "Let me export our dashboards to CSV for the monthly board pack"\./);
    assert.match(out.message, /The Loopwise team$/);
  });

  it('simulates shipNow with one failure and writes nothing', async () => {
    const { deps, writes, ready } = demoDeps();
    await ready;
    const out = await ship({ issueKey: 'LOOP-1', force: false }, deps);
    assert.equal(out.demo, true);
    const failed = out.results.filter((r) => r.status === 'failed');
    assert.deepEqual(failed.map((r) => r.error), ['Request is closed for comments']);
    assert.deepEqual(out.results.filter((r) => r.status === 'skipped').map((r) => r.error), ['Customer opted out']);
    assert.equal(out.customersNotified, out.results.filter((r) => r.status === 'sent').length);
    assert.deepEqual(writes, []);
  });

  it('builds the demo board with metrics and unlinked requests', async () => {
    const { deps, ready } = demoDeps();
    await ready;
    const board = await demandBoard(deps);
    assert.equal(board.demo, true);
    assert.equal(board.features.length, 6);
    assert.ok(board.unlinked.length >= 5);
    assert.ok(board.metrics.loopClosedRate > 0 && board.metrics.loopClosedRate < 1);
    assert.ok(board.metrics.customersWaiting > 0 && board.metrics.longestWaitDays >= board.metrics.avgDaysWaiting);
    assert.equal(board.features.filter((f) => f.status === 'shipped').length, 2);
  });

  it('has ~30 customers, three months of history and a reply quote each month', async () => {
    const demo = buildDemo(NOW);
    const names = new Set([...demo.features.flatMap((f) => f.requests.map((r) => r.customer)), ...demo.unlinked.map((u) => u.reporter)]);
    assert.equal(names.size, 30);
    const { deps, ready } = demoDeps();
    await ready;
    for (const month of ['2026-12', '2026-11', '2026-10']) {
      const w = await wrapped(month, deps);
      assert.equal(w.demo, true);
      assert.ok(w.featuresShipped >= 2, month);
      assert.equal(w.quote.kind, 'reply');
      assert.ok(w.builders.length >= 2 && typeof w.builders[0].name === 'string');
      assert.ok(Number.isInteger(w.metrics.avgDaysToClose));
    }
    assert.equal((await wrapped('2026-01', deps)).featuresShipped, 0);
  });

  it('reports configured in demo mode without calling Jira for anything but projects', async () => {
    const { deps, ready } = demoDeps();
    await ready;
    deps.jira = { listProjects: async () => { throw new Error('403'); } };
    const setup = await getSetup(deps);
    assert.deepEqual([setup.demo, setup.configured, setup.projects], [true, true, []]);
  });
});

describe('demo mode off', () => {
  it('uses real data and flags demo:false', async () => {
    const deps = createBroadcastDeps();
    const out = await issueDemand('LOOP-7', deps);
    assert.equal(out.demo, false);
    assert.equal(out.count, 2);
    assert.deepEqual(out.reactions, []);
    const shipped = await ship({ issueKey: 'LOOP-7' }, deps);
    assert.deepEqual([shipped.demo, shipped.status], [false, 'sent']);
    assert.equal(deps.calls.publicComments.length, 2);
  });

  it('maps listed projects in getSetup', async () => {
    const deps = createBroadcastDeps();
    deps.jira.listProjects = async () => [{ key: 'LOOP', name: 'Loopwise', projectTypeKey: 'software' }];
    const setup = await getSetup(deps);
    assert.deepEqual(setup.projects, [{ key: 'LOOP', name: 'Loopwise', type: 'software' }]);
    assert.equal(setup.demo, false);
  });

  it('computes the real board metrics from the ledger', async () => {
    const deps = createBroadcastDeps();
    const done = { ...(await deps.jira.getIssue()), key: 'LOOP-7' };
    const open = {
      key: 'LOOP-8',
      fields: { summary: 'Other', status: { statusCategory: { key: 'new' } }, issuelinks: [{ inwardIssue: { key: 'HELP-3', fields: { summary: 's' } } }] },
    };
    await ship({ issueKey: 'LOOP-7' }, deps);
    deps.jira.searchIssues = async () => [done, open];
    deps.jsm.listUnlinkedRequests = async () => [];
    deps.jsm.listRequestInfo = async () =>
      new Map([['HELP-1', { customerName: 'A', createdAt: '2026-11-04' }], ['HELP-2', { customerName: 'B', createdAt: '2026-11-04' }], ['HELP-3', { customerName: 'C', createdAt: '2026-12-05T10:00:00Z' }]]);
    const board = await demandBoard(deps);
    assert.deepEqual(board.metrics, { loopClosedRate: 1, customersWaiting: 1, avgDaysWaiting: 5, longestWaitDays: 5 });
  });
});

describe('demo delivery routes', () => {
  it('simulates all four routes, with accounts on the board, panel and Wrapped', async () => {
    const { deps, writes, ready } = demoDeps();
    await ready;
    const out = await ship({ issueKey: 'LOOP-1' }, deps);
    assert.deepEqual(out.routes.marketing, { status: 'drafted', pageTitle: 'Release notes · December 2026', url: '#demo' });
    assert.deepEqual(out.routes.support, { customersNotified: out.customersNotified, failed: 1 });
    assert.deepEqual(out.routes.finance, { month: '2026-12', monthLabel: 'December' });
    assert.ok(out.routes.sales.accounts.length >= 3);
    assert.match(out.routes.sales.note, /Accounts that asked: Acme Corp \(3\), Globex \(2\)/);
    assert.deepEqual(writes, []);

    const panel = await issueDemand('LOOP-1', deps);
    assert.deepEqual(panel.accounts, out.routes.sales.accounts);
    assert.equal(panel.individuals, out.routes.sales.individuals);
    assert.equal(panel.routes, null);

    const board = await demandBoard(deps);
    assert.ok(board.features.every((f) => Number.isInteger(f.accounts)) && board.features.some((f) => f.accounts > 0));
    assert.ok((await wrapped('2026-12', deps)).accountsUnblocked > 0);
  });
});
