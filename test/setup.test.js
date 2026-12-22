import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDemo, demoBoard } from '../src/lib/demo-data.js';
import { createLedger, DEFAULT_SETTINGS, sanitizeSettingsPatch } from '../src/lib/ledger.js';
import { toSettings } from '../src/lib/view-models.js';
import { demandBoard, getSetup, issueDemand, preview, ship, wrapped } from '../src/service.js';
import { createFakeStore } from './fakes.js';

const NOW = new Date('2026-12-10T10:00:00Z');

/** An app nobody has configured yet; any real call fails the test. */
function freshDeps() {
  const forbidden = new Proxy({}, { get: (_t, name) => () => assert.fail(`real call: ${String(name)}`) });
  const store = createFakeStore();
  return { deps: { ledger: createLedger(store), jira: forbidden, jsm: forbidden, now: () => NOW }, store };
}

describe('demo first: an unconfigured app shows sample data', () => {
  it('has no project keys by default and autoSend off', () => {
    assert.deepEqual([DEFAULT_SETTINGS.devProjectKey, DEFAULT_SETTINGS.jsmProjectKey, DEFAULT_SETTINGS.autoSend], ['', '', false]);
  });

  it('every data resolver answers with demo data and setupNeeded, writing nothing', async () => {
    const { deps, store } = freshDeps();
    const panel = await issueDemand('LOOP-1', deps);
    const board = await demandBoard(deps);
    const wrap = await wrapped('2026-12', deps);
    const prev = await preview('LOOP-1', deps);
    const sent = await ship({ issueKey: 'LOOP-1', force: false }, deps);
    for (const out of [panel, board, wrap, prev, sent]) assert.deepEqual([out.demo, out.setupNeeded], [true, true]);
    assert.ok(panel.count >= 6 && board.features.length === 6 && wrap.featuresShipped >= 2);
    assert.equal(sent.results.filter((r) => r.status === 'failed').length, 1);
    assert.equal(store.data.size, 0);
  });

  it('is configured once both project keys are saved, and then reads real data', async () => {
    const { deps } = freshDeps();
    await deps.ledger.saveSettings({ devProjectKey: 'LOOP' });
    assert.equal((await issueDemand('LOOP-1', deps)).setupNeeded, true);
    await deps.ledger.saveSettings({ jsmProjectKey: 'HELP' });
    await assert.rejects(issueDemand('LOOP-1', deps), /real call/);
  });

  it('demo mode on purpose is demo but not "setup needed"', async () => {
    const { deps } = freshDeps();
    await deps.ledger.saveSettings({ demoMode: true });
    const board = await demandBoard(deps);
    assert.deepEqual([board.demo, board.setupNeeded], [true, false]);
  });

  it('getSetup reports setupNeeded and the settings carry autoSend', async () => {
    const { deps } = freshDeps();
    deps.jira = { listProjects: async () => [] };
    const setup = await getSetup(deps);
    assert.deepEqual([setup.configured, setup.setupNeeded, setup.settings.autoSend], [false, true, false]);
    assert.equal(toSettings({ ...DEFAULT_SETTINGS, autoSend: true }).autoSend, true);
    assert.deepEqual(sanitizeSettingsPatch({ autoSend: true }), { autoSend: true });
    assert.deepEqual(sanitizeSettingsPatch({ autoSend: 'yes' }), { autoSend: false });
    deps.jira.listProjects = async () => [];
    await deps.ledger.saveSettings({ devProjectKey: 'LOOP', jsmProjectKey: 'HELP' });
    assert.deepEqual([(await getSetup(deps)).configured, (await getSetup(deps)).setupNeeded], [true, false]);
  });
});

describe('demo data additions', () => {
  it('has unlinked requests with real-matcher suggestions: 3 high, 1 medium, 1+ none', () => {
    const { unlinked } = demoBoard(NOW);
    const by = (confidence) => unlinked.filter((u) => u.suggestion?.confidence === confidence);
    assert.equal(by('high').length, 3);
    assert.equal(by('medium').length, 1);
    assert.ok(unlinked.filter((u) => !u.suggestion).length >= 1);
    const spreadsheet = unlinked.find((u) => /spreadsheet/.test(u.summary));
    assert.equal(spreadsheet.suggestion.featureKey, 'LOOP-31');
    assert.equal(spreadsheet.suggestion.confidence, 'high');
    assert.ok(spreadsheet.suggestion.matchedTerms.includes('spreadsheet'));
  });

  it('shows suggestions on the demo board and counts them', async () => {
    const { deps } = freshDeps();
    const board = await demandBoard(deps);
    assert.equal(board.suggestionsCount, 4);
    assert.equal(board.unlinked.filter((u) => u.suggestion).length, 4);
    assert.ok(board.unlinked.every((u) => 'suggestion' in u));
  });

  it('has exactly one opted-out recipient on the top feature, with daysWaited on everyone', async () => {
    const { deps } = freshDeps();
    const panel = await issueDemand('LOOP-1', deps);
    assert.deepEqual(panel.requests.filter((r) => r.optedOut).length, 1);
    assert.ok(panel.requests.every((r) => Number.isInteger(r.daysWaited) && r.daysWaited >= 0));
    assert.equal(panel.ready, false);
    assert.equal(buildDemo(NOW).features[0].requests.filter((r) => r.optedOut).length, 1);
  });

  it('simulated ship skips the opted-out recipient and honours exclude', async () => {
    const { deps } = freshDeps();
    const panel = await issueDemand('LOOP-1', deps);
    const heldKey = panel.requests.find((r) => !r.optedOut).requestKey;
    const out = await ship({ issueKey: 'LOOP-1', exclude: [heldKey] }, deps);
    assert.deepEqual(out.results.filter((r) => r.status === 'skipped').map((r) => r.error).sort(), ['Customer opted out', 'Held back']);
    assert.equal(out.results.find((r) => r.requestKey === heldKey).status, 'skipped');
    assert.equal(out.customersNotified, out.results.filter((r) => r.status === 'sent').length);
    assert.equal(out.routes.support.customersNotified, out.customersNotified);
  });

  it('previews the smart message for the first demo customer', async () => {
    const { deps } = freshDeps();
    const out = await preview('LOOP-1', deps);
    assert.match(out.message, /^Hi Grace,\n\nOn \d+ \w+ 2026 you asked us: "Let me export our dashboards to CSV for the monthly board pack"\./);
    assert.match(out.message, /You weren't alone: 7 other customers asked for the same thing\./);
  });
});
