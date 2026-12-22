import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { run as suggestLinksAction } from '../src/actions/suggest-links.js';
import { createLedger } from '../src/lib/ledger.js';
import { demandBoard, dismissSuggestion, linkAllSuggested, linkRequest } from '../src/service.js';
import { createFakeStore } from './fakes.js';

const NOW = new Date('2026-12-10T10:00:00Z');
const featureIssue = (key, summary, category = 'new', resolutiondate) => ({
  key,
  fields: { summary, status: { name: 'x', statusCategory: { key: category } }, issuelinks: [], resolutiondate, description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Details' }] }] } },
});

function scoutDeps({ features, inbox, linkCalls = [], failLink = [] } = {}) {
  const store = createFakeStore();
  store.data.set('settings', { devProjectKey: 'LOOP', jsmProjectKey: 'HELP' });
  return {
    ledger: createLedger(store),
    store,
    linkCalls,
    now: () => NOW,
    jira: {
      getOrganizationFieldId: async () => null,
      searchIssues: async () => features ?? [
        featureIssue('LOOP-1', 'CSV export of any dashboard'),
        featureIssue('LOOP-2', 'Dark mode', 'done', '2026-12-01T00:00:00Z'),
        featureIssue('LOOP-3', 'Old dark theme', 'done', '2026-09-01T00:00:00Z'),
      ],
      linkIssues: async (issueKey, requestKey) => {
        if (failLink.includes(requestKey)) throw new Error('Link failed');
        linkCalls.push([issueKey, requestKey]);
      },
    },
    jsm: {
      listUnlinkedRequests: async () => inbox ?? [
        { key: 'HELP-10', summary: 'Download my dashboards as a spreadsheet', description: '', reporter: 'Ann', createdAt: '2026-12-01' },
        { key: 'HELP-11', summary: 'Please add a dark theme', description: '', reporter: 'Bob', createdAt: '2026-12-02' },
        { key: 'HELP-12', summary: 'Invoices in euro', description: '', reporter: 'Cy', createdAt: '2026-12-03' },
      ],
      listRequestInfo: async () => new Map(),
    },
  };
}

describe('getDemandBoard suggestions', () => {
  it('adds a suggestion per unlinked request, counts them, and ignores features shipped long ago', async () => {
    const deps = scoutDeps();
    const board = await demandBoard(deps);
    assert.equal(board.setupNeeded, false);
    assert.equal(board.demo, false);
    const byKey = Object.fromEntries(board.unlinked.map((u) => [u.requestKey, u.suggestion]));
    assert.equal(byKey['HELP-10'].featureKey, 'LOOP-1');
    assert.equal(byKey['HELP-10'].confidence, 'high');
    assert.equal(byKey['HELP-11'].featureKey, 'LOOP-2');
    assert.equal(byKey['HELP-12'], null);
    assert.equal(board.suggestionsCount, 2);
    assert.deepEqual(Object.keys(byKey['HELP-10']).sort(), ['confidence', 'featureKey', 'featureSummary', 'matchedTerms', 'score']);
  });

  it('never suggests a dismissed pair again, in the board and in the Rovo action', async () => {
    const deps = scoutDeps();
    assert.deepEqual(await dismissSuggestion({ requestKey: 'HELP-10', featureKey: 'LOOP-1' }, deps), { demo: false, ok: true, setupNeeded: false });
    await dismissSuggestion({ requestKey: 'HELP-10', featureKey: 'LOOP-1' }, deps);
    assert.deepEqual(deps.store.data.get('dismissed:HELP-10'), ['LOOP-1']);
    const board = await demandBoard(deps);
    assert.equal(board.unlinked.find((u) => u.requestKey === 'HELP-10').suggestion, null);
    assert.equal(board.suggestionsCount, 1);
    const action = await suggestLinksAction({}, {}, deps);
    assert.deepEqual(action.suggestions.map((s) => s.requestKey), ['HELP-11']);
  });
});

describe('link resolvers', () => {
  it('linkRequest creates the issue link with the existing helper', async () => {
    const deps = scoutDeps();
    assert.deepEqual(await linkRequest({ requestKey: 'HELP-10', featureKey: 'LOOP-1' }, deps), { demo: false, ok: true, setupNeeded: false });
    assert.deepEqual(deps.linkCalls, [['LOOP-1', 'HELP-10']]);
  });

  it('linkRequest reports errors instead of throwing, and rejects keys of the wrong project or shape', async () => {
    const failing = scoutDeps({ failLink: ['HELP-10'] });
    const out = await linkRequest({ requestKey: 'HELP-10', featureKey: 'LOOP-1' }, failing);
    assert.deepEqual([out.ok, out.error], [false, 'Link failed']);
    const wrongProject = await linkRequest({ requestKey: 'OTHER-1', featureKey: 'LOOP-1' }, scoutDeps());
    assert.equal(wrongProject.ok, false);
    assert.match(wrongProject.error, /Not requests of project HELP/);
    assert.equal((await linkRequest({ requestKey: 'nope', featureKey: 'LOOP-1' }, scoutDeps())).ok, false);
  });

  it('linkAllSuggested links every pair, grouped by feature, and lists failures', async () => {
    const deps = scoutDeps({ failLink: ['HELP-12'] });
    const out = await linkAllSuggested({ pairs: [
      { requestKey: 'HELP-10', featureKey: 'LOOP-1' }, { requestKey: 'HELP-11', featureKey: 'LOOP-2' },
      { requestKey: 'HELP-12', featureKey: 'LOOP-2' }, { requestKey: 'bad', featureKey: 'LOOP-2' },
    ] }, deps);
    assert.equal(out.linked, 2);
    assert.deepEqual(out.failed.map((f) => f.requestKey).sort(), ['HELP-12', 'bad']);
    assert.deepEqual(deps.linkCalls.sort(), [['LOOP-1', 'HELP-10'], ['LOOP-2', 'HELP-11']]);
    assert.equal(out.demo, false);
  });

  it('linkAllSuggested caps at 25 pairs', async () => {
    const deps = scoutDeps();
    const pairs = Array.from({ length: 30 }, (_, i) => ({ requestKey: `HELP-${i + 1}`, featureKey: 'LOOP-1' }));
    const out = await linkAllSuggested({ pairs }, deps);
    assert.equal(out.linked, 25);
    assert.equal(out.failed.length, 5);
    assert.match(out.failed[0].error, /25/);
    assert.equal((await linkAllSuggested({ pairs: 'x' }, deps)).linked, 0);
  });

  it('in demo mode they say ok and store or link nothing', async () => {
    const deps = scoutDeps();
    await deps.ledger.saveSettings({ demoMode: true });
    deps.jira = new Proxy({}, { get: () => () => assert.fail('real call') });
    const before = new Map(deps.store.data);
    assert.deepEqual(await linkRequest({ requestKey: 'HELP-1', featureKey: 'LOOP-1' }, deps), { demo: true, ok: true, setupNeeded: false });
    assert.deepEqual(await linkAllSuggested({ pairs: [{ requestKey: 'HELP-1', featureKey: 'LOOP-1' }, { requestKey: 'HELP-2', featureKey: 'LOOP-1' }] }, deps), { demo: true, linked: 2, failed: [], setupNeeded: false });
    assert.deepEqual(await dismissSuggestion({ requestKey: 'HELP-1', featureKey: 'LOOP-1' }, deps), { demo: true, ok: true, setupNeeded: false });
    assert.deepEqual(deps.store.data, before);
  });
});

describe('suggest-links Rovo action', () => {
  it('returns only unlinked requests with a suggestion, high confidence first', async () => {
    const deps = scoutDeps();
    const out = await suggestLinksAction({}, {}, deps);
    assert.equal(out.project, 'HELP');
    assert.equal(out.count, 2);
    assert.deepEqual(out.suggestions.map((s) => s.requestKey).sort(), ['HELP-10', 'HELP-11']);
    const first = out.suggestions.find((s) => s.requestKey === 'HELP-10');
    assert.deepEqual(Object.keys(first).sort(), ['confidence', 'customer', 'featureKey', 'featureSummary', 'matchedTerms', 'requestKey', 'summary']);
    assert.deepEqual([first.customer, first.featureKey], ['Ann', 'LOOP-1']);
    assert.ok(first.matchedTerms.length >= 1);
  });

  it('returns an empty list when nothing matches', async () => {
    const out = await suggestLinksAction({}, {}, scoutDeps({ inbox: [{ key: 'HELP-1', summary: 'Invoices in euro', description: '', reporter: 'Cy' }] }));
    assert.deepEqual([out.count, out.suggestions], [0, []]);
  });
});

describe('manifest wiring', () => {
  it('declares the suggest-links action, function and agent action', async () => {
    const { readFile } = await import('node:fs/promises');
    const { parse } = await import('yaml');
    const manifest = parse(await readFile(new URL('../manifest.yml', import.meta.url), 'utf8'));
    assert.ok(manifest.modules.action.some((a) => a.key === 'suggest-links' && a.function === 'suggest-links-fn' && a.actionVerb === 'GET'));
    assert.ok(manifest.modules.function.some((f) => f.key === 'suggest-links-fn' && f.handler === 'actions/suggest-links.run'));
    const [scout] = manifest.modules['rovo:agent'];
    assert.ok(scout.actions.includes('suggest-links'));
    assert.match(scout.prompt, /call suggest-links first/);
    assert.match(scout.prompt, /Always ask before linking/);
    assert.ok(manifest.app.storage.entities[0].attributes.notifiedKeys);
  });
});
