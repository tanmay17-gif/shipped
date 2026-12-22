import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRequestKeys } from '../src/actions/request-keys.js';
import { rankDemand } from '../src/lib/demand.js';
import { adfToText, isDoneTransition, linkedRequests, pickIssueType, projectKeyOf, statusChange } from '../src/lib/jira.js';
import { issueWithLinks } from './fakes.js';

const statusEvent = (to, status) => ({
  issue: { key: 'LOOP-7', fields: status ? { status } : {} },
  changelog: { items: [{ field: 'status', fieldId: 'status', from: '1', to }] },
});

describe('isDoneTransition', () => {
  const neverCalled = async () => assert.fail('category should come from the payload');

  it('is true when the payload already carries a done category for the new status', async () => {
    const event = statusEvent('3', { id: '3', name: 'Shipped', statusCategory: { key: 'done' } });
    assert.equal(await isDoneTransition(event, neverCalled), true);
  });

  it('relies on the category, not the status name', async () => {
    const event = statusEvent('3', { id: '3', name: 'Done', statusCategory: { key: 'indeterminate' } });
    assert.equal(await isDoneTransition(event, neverCalled), false);
  });

  it('fetches the category when the payload lacks it', async () => {
    const asked = [];
    const lookup = async (id) => (asked.push(id), 'done');
    assert.equal(await isDoneTransition(statusEvent('10001'), lookup), true);
    assert.deepEqual(asked, ['10001']);
  });

  it('ignores a stale embedded status that is not the new one', async () => {
    const event = statusEvent('5', { id: '4', name: 'Old', statusCategory: { key: 'done' } });
    assert.equal(await isDoneTransition(event, async () => 'indeterminate'), false);
  });

  it('is false for updates that did not touch status', async () => {
    const event = { issue: { key: 'LOOP-7' }, changelog: { items: [{ field: 'summary', fieldId: 'summary' }] } };
    assert.equal(await isDoneTransition(event, neverCalled), false);
    assert.equal(await isDoneTransition({ issue: { key: 'LOOP-7' } }, neverCalled), false);
    assert.equal(statusChange(undefined), undefined);
  });
});

describe('linkedRequests', () => {
  it('keeps only links into the JSM project, in either direction', () => {
    const issue = issueWithLinks(['HELP-1']);
    issue.fields.issuelinks.push({ outwardIssue: { key: 'HELP-2', fields: { summary: 'Outward' } } });
    assert.deepEqual(linkedRequests(issue, 'HELP').map((r) => r.key), ['HELP-1', 'HELP-2']);
  });

  it('collapses duplicate links and does not confuse similar project keys', () => {
    const issue = issueWithLinks(['HELP-1', 'HELP-1']);
    issue.fields.issuelinks.push({ inwardIssue: { key: 'HELPDESK-4', fields: { summary: 'Other project' } } });
    assert.deepEqual(linkedRequests(issue, 'HELP').map((r) => r.key), ['HELP-1']);
  });

  it('returns nothing for an issue without links', () => {
    assert.deepEqual(linkedRequests({ fields: {} }, 'HELP'), []);
    assert.equal(projectKeyOf('MY_APP-12'), 'MY_APP');
  });
});

describe('rankDemand', () => {
  it('sorts by linked customers, drops unrequested issues, breaks ties by key', () => {
    const make = (key, requests) => ({ ...issueWithLinks(requests), key, fields: { ...issueWithLinks(requests).fields, summary: key } });
    const ranked = rankDemand([make('LOOP-3', ['HELP-1']), make('LOOP-1', []), make('LOOP-2', ['HELP-2', 'HELP-3']), make('LOOP-4', ['HELP-4'])], 'HELP');
    assert.deepEqual(ranked.map((f) => [f.issueKey, f.customerCount]), [['LOOP-2', 2], ['LOOP-3', 1], ['LOOP-4', 1]]);
  });
});

describe('helpers', () => {
  it('parseRequestKeys accepts comma lists and arrays, rejects foreign keys', () => {
    assert.deepEqual(parseRequestKeys('help-1, HELP-2 help-1', 'HELP'), ['HELP-1', 'HELP-2']);
    assert.deepEqual(parseRequestKeys(['HELP-9'], 'HELP'), ['HELP-9']);
    assert.throws(() => parseRequestKeys('HELP-1, LOOP-2', 'HELP'), /LOOP-2/);
    assert.throws(() => parseRequestKeys('', 'HELP'), /No request keys/);
  });

  it('pickIssueType prefers Story, then Task, and skips subtasks', () => {
    const types = [{ id: '1', name: 'Sub-task', subtask: true }, { id: '2', name: 'Task' }, { id: '3', name: 'Story' }];
    assert.equal(pickIssueType(types).id, '3');
    assert.equal(pickIssueType(types.slice(0, 2)).id, '2');
    assert.equal(pickIssueType([types[0]]), undefined);
  });

  it('adfToText flattens paragraphs', () => {
    const adf = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Need' }, { type: 'text', text: ' dark mode' }] }] };
    assert.equal(adfToText(adf), 'Need dark mode');
    assert.equal(adfToText(null), '');
  });
});
