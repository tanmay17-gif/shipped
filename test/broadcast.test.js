import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runBroadcast } from '../src/broadcast.js';
import { sanitizeSettingsPatch } from '../src/lib/ledger.js';
import { run as onIssueUpdated } from '../src/trigger.js';
import { createBroadcastDeps } from './fakes.js';

describe('runBroadcast', () => {
  it('comments publicly on every linked request, thanks the builder, and records the event', async () => {
    const deps = createBroadcastDeps();
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);

    assert.equal(result.status, 'sent');
    assert.deepEqual(result.results.map((r) => [r.requestKey, r.status]), [['HELP-1', 'sent'], ['HELP-2', 'sent']]);
    assert.deepEqual(deps.calls.publicComments.map((c) => c.key), ['HELP-1', 'HELP-2']);
    assert.match(deps.calls.publicComments[0].text, /^Hi Customer,\n\nOn 4 November 2026 you asked us: "Please add HELP-1"\./);
    assert.equal(deps.calls.devComments.length, 1);
    assert.equal(deps.calls.devComments[0].body.content[0].content.some((n) => n.type === 'mention' && n.attrs.id === 'acc-1'), true);

    const [stored] = await deps.ledger.listShipEventsByMonth('2026-12');
    assert.equal(stored.customersNotified, 2);
    assert.deepEqual(stored.requestKeys, ['HELP-1', 'HELP-2']);
    assert.deepEqual(stored.requestedDates, ['2026-11-04T09:30:00.000Z', '2026-11-04T09:30:00.000Z']);
    assert.deepEqual(stored.builders, ['acc-1']);
    assert.equal(stored.quote.text, 'Please add HELP-1');
  });

  it('sends exactly once: a second run is skipped, and so is a forced run (nobody is notified twice)', async () => {
    const deps = createBroadcastDeps();
    await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    const again = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.deepEqual([again.status, again.reason], ['skipped', 'already-shipped']);
    assert.equal(deps.calls.publicComments.length, 2);

    const forced = await runBroadcast({ issueKey: 'LOOP-7', force: true }, deps);
    assert.deepEqual([forced.status, forced.reason], ['skipped', 'nothing-to-send']);
    assert.deepEqual(forced.results.map((r) => [r.status, r.error]), [['skipped', 'Already notified'], ['skipped', 'Already notified']]);
    assert.equal(deps.calls.publicComments.length, 2);
  });

  it('records partial failures per request instead of throwing them away', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2', 'HELP-3'], failOn: ['HELP-2'] });
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    const { status, event } = result;

    assert.equal(status, 'partial');
    assert.deepEqual(event.requestKeys, ['HELP-1', 'HELP-3']);
    assert.deepEqual(event.errors, ['HELP-2: JSM said 500']);
    assert.deepEqual(result.results.map((r) => [r.requestKey, r.status, r.error]), [['HELP-1', 'sent', undefined], ['HELP-2', 'failed', 'JSM said 500'], ['HELP-3', 'sent', undefined]]);
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), true);
  });

  it('keeps the customers notified when only the thank-you comment fails', async () => {
    const deps = createBroadcastDeps({ failThanks: true });
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    const { status, event } = result;
    assert.equal(status, 'partial');
    assert.equal(event.customersNotified, 2);
    assert.match(event.errors[0], /Thank-you comment on LOOP-7: 403 forbidden/);
  });

  it('releases the lock when nobody could be notified, so a retry is possible', async () => {
    const deps = createBroadcastDeps({ failOn: ['HELP-1', 'HELP-2'] });
    const { status } = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.equal(status, 'failed');
    assert.equal(deps.calls.devComments.length, 0);
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), false);
  });

  it('does nothing, and takes no lock, when no request is linked', async () => {
    const deps = createBroadcastDeps({ requestKeys: [] });
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.deepEqual([result.status, result.reason], ['skipped', 'no-linked-requests']);
    assert.equal(await deps.ledger.isShipLocked('LOOP-7'), false);
  });

  it('lets only one of two concurrent runs send', async () => {
    const deps = createBroadcastDeps();
    const results = await Promise.all([runBroadcast({ issueKey: 'LOOP-7' }, deps), runBroadcast({ issueKey: 'LOOP-7' }, deps)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['sent', 'skipped']);
    assert.equal(deps.calls.publicComments.length, 2);
  });
});

describe('on-issue-updated trigger', () => {
  const doneEvent = (key = 'LOOP-7') => ({
    issue: { key, fields: { status: { id: '3', statusCategory: { key: 'done' } } } },
    changelog: { items: [{ fieldId: 'status', to: '3' }] },
  });

  it('broadcasts on a transition into Done', async () => {
    const deps = createBroadcastDeps({ autoSend: true });
    const result = await onIssueUpdated(doneEvent(), {}, deps);
    assert.equal(result.status, 'sent');
  });

  it('ignores issues of other projects and non-Done updates', async () => {
    const deps = createBroadcastDeps({ autoSend: true });
    assert.equal((await onIssueUpdated(doneEvent('OTHER-1'), {}, deps)).reason, 'other-project');
    const edit = { issue: { key: 'LOOP-7' }, changelog: { items: [{ fieldId: 'summary' }] } };
    assert.equal((await onIssueUpdated(edit, {}, deps)).reason, 'not-done-transition');
    assert.equal(deps.calls.publicComments.length, 0);
  });
});

describe('settings validation', () => {
  it('normalises project keys and rejects invalid input', () => {
    assert.deepEqual(sanitizeSettingsPatch({ devProjectKey: ' loop ', useLlm: true, companyName: ' Loopwise ', demoMode: true }), {
      devProjectKey: 'LOOP', useLlm: true, companyName: 'Loopwise', demoMode: true,
    });
    assert.equal(sanitizeSettingsPatch({ demoMode: 'yes' }).demoMode, false);
    assert.throws(() => sanitizeSettingsPatch({ jsmProjectKey: 'help; DROP' }), /jsmProjectKey/);
    assert.throws(() => sanitizeSettingsPatch({ messageTemplate: '   ' }), /messageTemplate/);
  });

  it('ignores unknown fields', () => {
    assert.deepEqual(sanitizeSettingsPatch({ admin: true }), {});
  });
});
