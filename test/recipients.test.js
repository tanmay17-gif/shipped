import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runBroadcast } from '../src/broadcast.js';
import { createJsmClient, hasOptOutLabel } from '../src/lib/jsm.js';
import { issueDemand, ship } from '../src/service.js';
import { run as onIssueUpdated } from '../src/trigger.js';
import { createBroadcastDeps } from './fakes.js';

const KEYS = ['HELP-1', 'HELP-2', 'HELP-3'];
const statuses = (result) => result.results.map((r) => [r.requestKey, r.status, r.error]);
const sentTo = (deps) => deps.calls.publicComments.map((c) => c.key).sort();
const doneEvent = { issue: { key: 'LOOP-7', fields: { status: { id: '3', statusCategory: { key: 'done' } } } }, changelog: { items: [{ fieldId: 'status', to: '3' }] } };

describe('opt-out label', () => {
  it('recognises shipped-optout, case-insensitively, and ignores junk', () => {
    assert.equal(hasOptOutLabel(['bug', 'Shipped-OptOut']), true);
    assert.equal(hasOptOutLabel(['bug']), false);
    assert.equal(hasOptOutLabel(undefined), false);
    assert.equal(hasOptOutLabel([{ name: 'shipped-optout' }]), false);
  });

  it('reads labels with the organization when reading a request, on both read paths', async () => {
    const desk = { ok: true, status: 200, json: async () => ({ reporter: { displayName: 'Ada' }, createdDate: { iso8601: 'T' }, requestFieldValues: [] }), text: async () => '{}' };
    const jira = { getIssue: async () => ({ fields: { labels: ['shipped-optout'], customfield_1: [{ name: 'Acme' }] } }) };
    const viaDesk = await createJsmClient(jira, async () => desk).getRequestInfo('HELP-1', 'customfield_1');
    assert.deepEqual([viaDesk.optedOut, viaDesk.organization, viaDesk.labelsUnknown], [true, 'Acme', false]);
    const broken = { ok: false, status: 500, json: async () => ({}), text: async () => '' };
    const viaJira = await createJsmClient({ getIssue: async () => ({ fields: { reporter: { displayName: 'Al' }, created: 'T', summary: 's', labels: ['x'] } }) }, async () => broken).getRequestInfo('HELP-1');
    assert.deepEqual([viaJira.optedOut, viaJira.customerName], [false, 'Al']);
  });

  it('flags the label as unknown when the issue cannot be read, so the request is held rather than guessed', async () => {
    const desk = { ok: true, status: 200, json: async () => ({ reporter: { displayName: 'Ada' }, createdDate: { iso8601: 'T' }, requestFieldValues: [] }), text: async () => '{}' };
    const info = await createJsmClient({ getIssue: async () => { throw new Error('boom'); } }, async () => desk).getRequestInfo('HELP-1');
    assert.equal(info.labelsUnknown, true);
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1'], infos: { 'HELP-1': { labelsUnknown: true } } });
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.deepEqual(statuses(result), [['HELP-1', 'failed', 'Could not verify the opt-out label']]);
    assert.equal(deps.calls.publicComments.length, 0);
  });
});

describe('recipient control in runBroadcast', () => {
  it('skips opted-out customers and records only the notified ones', async () => {
    const deps = createBroadcastDeps({ requestKeys: KEYS, optedOut: ['HELP-2'] });
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.equal(result.status, 'sent');
    assert.deepEqual(statuses(result), [['HELP-1', 'sent', undefined], ['HELP-2', 'skipped', 'Customer opted out'], ['HELP-3', 'sent', undefined]]);
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-3']);
    assert.deepEqual(result.event.notifiedKeys, ['HELP-1', 'HELP-3']);
    assert.equal(result.event.customersNotified, 2);
  });

  it('holds back excluded requests, then a forced re-ship reaches only them (never twice)', async () => {
    const deps = createBroadcastDeps({ requestKeys: KEYS });
    const first = await runBroadcast({ issueKey: 'LOOP-7', exclude: ['HELP-2'] }, deps);
    assert.deepEqual(statuses(first), [['HELP-1', 'sent', undefined], ['HELP-2', 'skipped', 'Held back'], ['HELP-3', 'sent', undefined]]);
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), true);

    const plain = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.deepEqual([plain.status, plain.reason], ['skipped', 'already-shipped']);

    const second = await runBroadcast({ issueKey: 'LOOP-7', force: true }, deps);
    assert.deepEqual(statuses(second), [['HELP-1', 'skipped', 'Already notified'], ['HELP-2', 'sent', undefined], ['HELP-3', 'skipped', 'Already notified']]);
    assert.equal(second.event.customersNotified, 1);
    assert.deepEqual(second.event.requestKeys, ['HELP-2']);
    assert.deepEqual(second.event.notifiedKeys, ['HELP-1', 'HELP-3', 'HELP-2']);

    const third = await runBroadcast({ issueKey: 'LOOP-7', force: true }, deps);
    assert.deepEqual([third.status, third.reason], ['skipped', 'nothing-to-send']);
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-2', 'HELP-3']);
    assert.equal(deps.calls.devComments.length, 2, 'one thank-you per ship that reached someone');
  });

  it('never notifies twice even when two forced re-ships run at the same time', async () => {
    const deps = createBroadcastDeps({ requestKeys: KEYS });
    await runBroadcast({ issueKey: 'LOOP-7', exclude: ['HELP-2', 'HELP-3'] }, deps);
    const runs = await Promise.all([runBroadcast({ issueKey: 'LOOP-7', force: true }, deps), runBroadcast({ issueKey: 'LOOP-7', force: true }, deps)]);
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-2', 'HELP-3']);
    assert.equal(runs.reduce((sum, r) => sum + (r.event?.customersNotified ?? 0), 0), 2);
  });

  it('never notifies twice when a forced run races the first ship', async () => {
    const deps = createBroadcastDeps({ requestKeys: KEYS });
    await Promise.all([runBroadcast({ issueKey: 'LOOP-7' }, deps), runBroadcast({ issueKey: 'LOOP-7', force: true }, deps)]);
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-2', 'HELP-3']);
  });

  it('does nothing and takes no lock when everyone is opted out or held back', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2'], optedOut: ['HELP-1'] });
    const result = await runBroadcast({ issueKey: 'LOOP-7', exclude: ['HELP-2'] }, deps);
    assert.deepEqual([result.status, result.reason], ['skipped', 'nothing-to-send']);
    assert.deepEqual(statuses(result), [['HELP-1', 'skipped', 'Customer opted out'], ['HELP-2', 'skipped', 'Held back']]);
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), false);
    assert.equal(deps.calls.publicComments.length, 0);
    const later = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.equal(later.status, 'sent', 'the hold can be lifted without force because nothing shipped');
    assert.deepEqual(sentTo(deps), ['HELP-2']);
  });

  it('lets a failed request be retried: the claim is released when the comment fails', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2'], failOn: ['HELP-2'] });
    const first = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.equal(first.status, 'partial');
    assert.deepEqual(first.event.notifiedKeys, ['HELP-1']);
    deps.jsm.addPublicComment = async (key, text) => void deps.calls.publicComments.push({ key, text });
    const retry = await runBroadcast({ issueKey: 'LOOP-7', force: true }, deps);
    assert.deepEqual(statuses(retry), [['HELP-1', 'skipped', 'Already notified'], ['HELP-2', 'sent', undefined]]);
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-2']);
  });

  it('keeps the lock when a forced re-ship fails completely, because someone was already told', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2'] });
    await runBroadcast({ issueKey: 'LOOP-7', exclude: ['HELP-2'] }, deps);
    deps.jsm.addPublicComment = async () => { throw new Error('JSM said 500'); };
    const retry = await runBroadcast({ issueKey: 'LOOP-7', force: true }, deps);
    assert.equal(retry.status, 'failed');
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), true);
  });

  it('treats old ship events without notifiedKeys as notified by their requestKeys', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2'] });
    await deps.ledger.saveShipEvent({ issueKey: 'LOOP-7', shippedAt: '2026-12-01T00:00:00.000Z', month: '2026-12', status: 'sent', requestKeys: ['HELP-1'] });
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.deepEqual(statuses(result), [['HELP-1', 'skipped', 'Already notified'], ['HELP-2', 'sent', undefined]]);
  });
});

describe('shipNow resolver', () => {
  it('passes exclude through and returns skipped rows', async () => {
    const deps = createBroadcastDeps({ requestKeys: KEYS, optedOut: ['HELP-3'] });
    const out = await ship({ issueKey: 'LOOP-7', exclude: ['HELP-1'] }, deps);
    assert.deepEqual([out.demo, out.setupNeeded, out.status, out.customersNotified], [false, false, 'sent', 1]);
    assert.deepEqual(out.results.map((r) => [r.requestKey, r.status, r.error]), [['HELP-1', 'skipped', 'Held back'], ['HELP-2', 'sent', undefined], ['HELP-3', 'skipped', 'Customer opted out']]);
    const forced = await ship({ issueKey: 'LOOP-7', force: true, exclude: [] }, deps);
    assert.equal(forced.customersNotified, 1);
    const again = await ship({ issueKey: 'LOOP-7', force: true }, deps);
    assert.deepEqual([again.status, again.reason, again.customersNotified], ['skipped', 'nothing-to-send', 0]);
    assert.equal(again.results.length, 3);
  });
});

describe('getIssueDemand additions', () => {
  it('shows optedOut and daysWaited per request, and "ready" for a Done issue that has not shipped', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2'], optedOut: ['HELP-2'] });
    const out = await issueDemand('LOOP-7', deps);
    assert.deepEqual(out.requests.map((r) => [r.requestKey, r.optedOut, r.daysWaited]), [['HELP-1', false, 36], ['HELP-2', true, 36]]);
    assert.equal(out.ready, true);
    assert.equal(out.shipped, null);
    await ship({ issueKey: 'LOOP-7' }, deps);
    const after = await issueDemand('LOOP-7', deps);
    assert.equal(after.ready, false);
    assert.equal(after.shipped.customersNotified, 1);
  });

  it('is not ready while the issue is still open', async () => {
    const deps = createBroadcastDeps({ status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } } });
    assert.equal((await issueDemand('LOOP-7', deps)).ready, false);
  });
});

describe('automatic Done trigger', () => {
  it('does nothing but report "ready" while autoSend is off (the default)', async () => {
    const deps = createBroadcastDeps();
    assert.equal((await deps.ledger.getSettings()).autoSend, false);
    const result = await onIssueUpdated(doneEvent, {}, deps);
    assert.deepEqual([result.status, result.reason], ['ready', 'auto-send-off']);
    assert.equal(deps.calls.publicComments.length, 0);
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), false);
    assert.equal((await issueDemand('LOOP-7', deps)).ready, true);
  });

  it('sends when autoSend is on, but never to opted-out customers, and only once', async () => {
    const deps = createBroadcastDeps({ requestKeys: KEYS, optedOut: ['HELP-2'], autoSend: true });
    const result = await onIssueUpdated(doneEvent, {}, deps);
    assert.equal(result.status, 'sent');
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-3']);
    assert.equal((await onIssueUpdated(doneEvent, {}, deps)).reason, 'already-shipped');
    assert.deepEqual(sentTo(deps), ['HELP-1', 'HELP-3']);
  });

  it('the founder can still ship by hand after a held trigger', async () => {
    const deps = createBroadcastDeps();
    await onIssueUpdated(doneEvent, {}, deps);
    const out = await ship({ issueKey: 'LOOP-7' }, deps);
    assert.equal(out.status, 'sent');
    assert.equal(out.customersNotified, 2);
  });

  it('does not notify opted-out customers even if the founder turns autoSend on later', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1'], optedOut: ['HELP-1'] });
    await deps.ledger.saveSettings({ autoSend: true });
    const result = await onIssueUpdated(doneEvent, {}, deps);
    assert.deepEqual([result.status, result.reason], ['skipped', 'nothing-to-send']);
    assert.equal(deps.calls.publicComments.length, 0);
  });
});
