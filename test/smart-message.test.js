import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runBroadcast } from '../src/broadcast.js';
import { DEFAULT_SETTINGS } from '../src/lib/ledger.js';
import { askLine, crowdLine, customerFacts, DEFAULT_MESSAGE_TEMPLATE, LEGACY_DEFAULT_MESSAGE_TEMPLATE, patienceLine, renderShipMessage } from '../src/lib/message.js';
import { createLedger } from '../src/lib/ledger.js';
import { createBroadcastDeps, createFakeStore } from './fakes.js';

const NOW = new Date('2026-12-10T10:00:00Z');
const settings = { ...DEFAULT_SETTINGS, companyName: 'Loopwise' };
const base = { settings, customerName: 'Grace Hopper', featureSummary: 'CSV export', requestedAt: '2026-12-01T09:00:00.000Z', requestSummary: 'Please let me export to CSV.' };

describe('line builders', () => {
  it('askLine: single ask vs repeat ask', () => {
    assert.equal(askLine({ requestCount: 1, requestedOn: '4 November 2026', words: 'Dark mode' }), 'On 4 November 2026 you asked us: "Dark mode".');
    assert.equal(askLine({ requestedOn: 'x', words: 'y' }), 'On x you asked us: "y".');
    assert.equal(askLine({ requestCount: 3, requestedOn: '4 November 2026', words: 'Dark mode' }), 'You asked about this 3 times — the last on 4 November 2026: "Dark mode".');
    assert.match(askLine({ requestCount: 2, requestedOn: 'a', words: 'b' }), /^You asked about this 2 times/);
  });

  it('crowdLine appears from 2 other customers, with a leading blank line', () => {
    assert.equal(crowdLine(0), '');
    assert.equal(crowdLine(1), '');
    assert.equal(crowdLine(2), "\n\nYou weren't alone: 2 other customers asked for the same thing.");
    assert.match(crowdLine(11), /: 11 other customers/);
  });

  it('patienceLine appears from 30 days, with a leading blank line', () => {
    assert.equal(patienceLine(0), '');
    assert.equal(patienceLine(29), '');
    assert.equal(patienceLine(30), '\n\nThanks for your patience over the last 30 days.');
    assert.match(patienceLine(112), /last 112 days\.$/);
  });
});

describe('renderShipMessage with the new default template', () => {
  it('quiet branch: one ask, few others, short wait', () => {
    assert.equal(
      renderShipMessage({ ...base, requestCount: 1, othersCount: 1, daysWaited: 9 }),
      'Hi Grace,\n\nOn 1 December 2026 you asked us: "Please let me export to CSV".\n\n' +
        'Good news: CSV export is live today.\n\nThank you for helping shape Loopwise.\nThe Loopwise team',
    );
  });

  it('repeat-ask branch', () => {
    const text = renderShipMessage({ ...base, requestCount: 2 });
    assert.match(text, /^Hi Grace,\n\nYou asked about this 2 times — the last on 1 December 2026: "Please let me export to CSV"\.\n\nGood news/);
    assert.doesNotMatch(text, /On 1 December/);
  });

  it('crowd branch', () => {
    const text = renderShipMessage({ ...base, othersCount: 4 });
    assert.match(text, /Good news: CSV export is live today\.\n\nYou weren't alone: 4 other customers asked for the same thing\.\n\nThank you/);
    assert.doesNotMatch(text, /patience/);
  });

  it('patience branch', () => {
    const text = renderShipMessage({ ...base, daysWaited: 45 });
    assert.match(text, /live today\.\n\nThanks for your patience over the last 45 days\.\n\nThank you/);
    assert.doesNotMatch(text, /weren't alone/);
  });

  it('all branches together keep paragraph breaks tidy', () => {
    const text = renderShipMessage({ ...base, requestCount: 3, othersCount: 6, daysWaited: 61 });
    assert.equal(
      text,
      'Hi Grace,\n\nYou asked about this 3 times — the last on 1 December 2026: "Please let me export to CSV".\n\n' +
        "Good news: CSV export is live today.\n\nYou weren't alone: 6 other customers asked for the same thing.\n\n" +
        'Thanks for your patience over the last 61 days.\n\nThank you for helping shape Loopwise.\nThe Loopwise team',
    );
    assert.doesNotMatch(text, /\n{3,}/);
  });

  it('exposes the new variables to custom templates', () => {
    const custom = { ...settings, messageTemplate: '{customerFirstName}: {requestCount}x, {othersCount} others, {daysWaited}d.{crowdLine}|{askLine}|{patienceLine}' };
    assert.equal(
      renderShipMessage({ ...base, settings: custom, requestCount: 2, othersCount: 3, daysWaited: 40 }),
      `Grace: 2x, 3 others, 40d.\n\nYou weren't alone: 3 other customers asked for the same thing.|You asked about this 2 times — the last on 1 December 2026: "Please let me export to CSV".|\n\nThanks for your patience over the last 40 days.`,
    );
  });

  it('keeps old custom templates working and defaults the new facts when callers omit them', () => {
    const old = { ...settings, messageTemplate: 'Hey {customerFirstName}, {featureSummary} is live. You asked on {requestedOn}: {customerWords}' };
    assert.equal(renderShipMessage({ ...base, settings: old }), 'Hey Grace, CSV export is live. You asked on 1 December 2026: Please let me export to CSV');
    const withVars = { ...settings, messageTemplate: '{requestCount}/{othersCount}/{daysWaited}' };
    assert.equal(renderShipMessage({ ...base, settings: withVars }), '1/0/0');
  });

  it('the legacy default renders exactly as before', () => {
    assert.equal(
      renderShipMessage({ ...base, settings: { ...settings, messageTemplate: LEGACY_DEFAULT_MESSAGE_TEMPLATE }, requestCount: 3, othersCount: 6, daysWaited: 61 }),
      'Hi Grace,\n\nOn 1 December 2026 you asked us: "Please let me export to CSV".\n\nGood news: CSV export is live today.\n\nThank you for helping shape Loopwise.\nThe Loopwise team',
    );
  });

  it('saved copies of the legacy default are upgraded to the new default; custom ones are kept', async () => {
    const store = createFakeStore();
    store.data.set('settings', { messageTemplate: LEGACY_DEFAULT_MESSAGE_TEMPLATE });
    assert.equal((await createLedger(store).getSettings()).messageTemplate, DEFAULT_MESSAGE_TEMPLATE);
    store.data.set('settings', { messageTemplate: 'Mine {featureSummary}' });
    assert.equal((await createLedger(store).getSettings()).messageTemplate, 'Mine {featureSummary}');
  });
});

describe('customerFacts', () => {
  const r = (key, customerName, requestedAt, summary = `ask ${key}`) => ({ key, customerName, requestedAt, summary, description: '' });

  it('counts a customer\'s requests, uses their latest, and counts other distinct customers', () => {
    const facts = customerFacts([
      r('H-1', 'Ann', '2026-10-01T00:00:00Z'), r('H-2', 'Bob', '2026-12-05T00:00:00Z'),
      r('H-3', 'ann ', '2026-11-20T00:00:00Z'), r('H-4', 'Cy', '2026-12-09T00:00:00Z'),
    ], NOW);
    const ann = facts.get('H-1');
    assert.deepEqual(ann, facts.get('H-3'));
    assert.deepEqual([ann.requestCount, ann.othersCount, ann.daysWaited, ann.requestedAt, ann.requestSummary], [2, 2, 70, '2026-11-20T00:00:00Z', 'ask H-3']);
    assert.deepEqual([facts.get('H-2').requestCount, facts.get('H-2').othersCount, facts.get('H-2').daysWaited], [1, 2, 5]);
  });

  it('treats nameless requests as separate customers and tolerates missing dates', () => {
    const facts = customerFacts([r('H-1', null, undefined), r('H-2', '', 'garbage')], NOW);
    assert.deepEqual([facts.get('H-1').requestCount, facts.get('H-1').othersCount, facts.get('H-1').daysWaited], [1, 1, null]);
  });
});

describe('messages sent by runBroadcast', () => {
  it('tells each customer the right story from facts', async () => {
    const keys = ['HELP-1', 'HELP-2', 'HELP-3', 'HELP-4'];
    const deps = createBroadcastDeps({
      requestKeys: keys,
      infos: {
        'HELP-1': { customerName: 'Ann', requestedAt: '2026-10-01T09:00:00Z', summary: 'CSV please' },
        'HELP-2': { customerName: 'Ann', requestedAt: '2026-12-08T09:00:00Z', summary: 'Still need CSV' },
        'HELP-3': { customerName: 'Bob', requestedAt: '2026-12-09T09:00:00Z', summary: 'Export to csv' },
        'HELP-4': { customerName: 'Cy', requestedAt: '2026-12-09T09:00:00Z', summary: 'Spreadsheet export' },
      },
    });
    await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    const text = (key) => deps.calls.publicComments.find((c) => c.key === key).text;
    for (const key of ['HELP-1', 'HELP-2']) {
      assert.match(text(key), /You asked about this 2 times — the last on 8 December 2026: "Still need CSV"\./);
      assert.match(text(key), /weren't alone: 2 other customers/);
      assert.match(text(key), /patience over the last 70 days/);
    }
    assert.match(text('HELP-3'), /^Hi Customer,|^Hi Bob,/);
    assert.match(text('HELP-3'), /On 9 December 2026 you asked us: "Export to csv"\./);
    assert.match(text('HELP-3'), /weren't alone: 2 other customers/);
    assert.doesNotMatch(text('HELP-3'), /patience/);
  });
});
