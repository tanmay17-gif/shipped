import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runBroadcast } from '../src/broadcast.js';
import { distinctAccountNames, findOrganizationFieldId, groupAccounts, organizationName } from '../src/lib/accounts.js';
import { buildReleaseSection, createConfluenceClient, escapeXml, firstParagraph, releasePageTitle } from '../src/lib/confluence.js';
import { createJiraClient } from '../src/lib/jira.js';
import { createJsmClient } from '../src/lib/jsm.js';
import { sanitizeSpaceKey } from '../src/lib/ledger.js';
import { buildSalesNote, buildSalesRoute, runMarketingRoute } from '../src/lib/routes.js';
import { accountsUnblocked } from '../src/lib/wrapped.js';
import { demandBoard, getSetup, issueDemand, ship } from '../src/service.js';
import { createBroadcastDeps, createFakeStore } from './fakes.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

describe('accounts helpers', () => {
  it('finds the Organizations field by schema', () => {
    const fields = [{ id: 'summary', schema: { type: 'string' } }, { id: 'customfield_10002', schema: { custom: 'com.atlassian.servicedesk:sd-customer-organizations' } }];
    assert.equal(findOrganizationFieldId(fields), 'customfield_10002');
    assert.equal(findOrganizationFieldId([]), null);
    assert.equal(findOrganizationFieldId(undefined), null);
  });

  it('takes the first organization name', () => {
    assert.equal(organizationName([{ id: '1', name: ' Acme Corp ' }, { name: 'Globex' }]), 'Acme Corp');
    assert.equal(organizationName([{ name: '' }, { name: 'Globex' }]), 'Globex');
    assert.equal(organizationName({ name: 'Solo' }), 'Solo');
    assert.equal(organizationName(null), null);
    assert.equal(organizationName([]), null);
  });

  it('groups accounts by requests desc and counts individuals', () => {
    const out = groupAccounts([
      { organization: 'Globex' }, { organization: 'Acme Corp' }, { organization: 'acme corp' }, { organization: null }, {}, { organization: 'Acme Corp' },
    ]);
    assert.deepEqual(out, { accounts: [{ name: 'Acme Corp', requests: 3 }, { name: 'Globex', requests: 1 }], individuals: 2 });
    assert.deepEqual(groupAccounts([]), { accounts: [], individuals: 0 });
  });

  it('lists distinct account names', () => {
    assert.deepEqual(distinctAccountNames([{ organization: 'A' }, { organization: 'a' }, { organization: null }, { organization: 'B' }]), ['A', 'B']);
  });

  it('sanitizes the space key', () => {
    assert.equal(sanitizeSpaceKey(' mkt-1 '), 'MKT1');
    assert.equal(sanitizeSpaceKey(undefined), '');
    assert.equal(sanitizeSpaceKey('~!'), '');
  });
});

describe('sales note', () => {
  it('matches the contract format', () => {
    const accounts = [{ name: 'Acme Corp', requests: 3 }, { name: 'Globex', requests: 2 }];
    assert.equal(
      buildSalesNote({ summary: 'CSV export', issueKey: 'LOOP-142', accounts, individuals: 2 }),
      'CSV export is live (LOOP-142). Accounts that asked: Acme Corp (3), Globex (2). Plus 2 individual customers.',
    );
  });
  it('handles singular, no individuals and no accounts', () => {
    const a = [{ name: 'Acme Corp', requests: 1 }];
    assert.match(buildSalesNote({ summary: 'S', issueKey: 'K-1', accounts: a, individuals: 1 }), /Plus 1 individual customer\.$/);
    assert.equal(buildSalesNote({ summary: 'S', issueKey: 'K-1', accounts: a, individuals: 0 }), 'S is live (K-1). Accounts that asked: Acme Corp (1).');
    assert.equal(buildSalesNote({ summary: 'S', issueKey: 'K-1', accounts: [], individuals: 2 }), 'S is live (K-1). Asked by 2 individual customers.');
  });
  it('builds the route from requests', () => {
    const route = buildSalesRoute({ summary: 'S', issueKey: 'K-1', requests: [{ organization: 'A' }, { organization: null }] });
    assert.deepEqual([route.accounts, route.individuals], [[{ name: 'A', requests: 1 }], 1]);
  });
});

describe('Confluence storage section', () => {
  it('escapes every piece of user text', () => {
    assert.equal(escapeXml(`<b>"Tom" & 'Jerry'</b>`), '&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;');
    const html = buildReleaseSection({
      summary: 'Export <script>alert(1)</script>',
      description: 'First & foremost.\nSecond paragraph.',
      customers: 3,
      accounts: 2,
      quote: { text: 'Love <it>', customer: 'A&B' },
      builders: ['Ada <L>', 'Bo'],
    });
    assert.equal(html.includes('<script>'), false);
    assert.match(html, /^<h2>Export &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h2><p>First &amp; foremost\.<\/p>/);
    assert.match(html, /<p>Requested by 3 customers across 2 accounts<\/p>/);
    assert.match(html, /<blockquote><p>“Love &lt;it&gt;” — A&amp;B<\/p><\/blockquote>/);
    assert.match(html, /<p>Built by Ada &lt;L&gt;, Bo<\/p>$/);
    assert.equal(html.includes('Second paragraph'), false);
  });
  it('omits missing parts and uses singular wording', () => {
    const html = buildReleaseSection({ summary: 'S', description: '', customers: 1, accounts: 0, quote: null, builders: [] });
    assert.equal(html, '<h2>S</h2><p>Requested by 1 customer</p>');
    assert.match(buildReleaseSection({ summary: 'S', customers: 1, accounts: 1 }), /1 customer across 1 account</);
    assert.equal(firstParagraph('\n\n  hi \nthere'), 'hi');
  });
  it('titles the month page', () => {
    assert.equal(releasePageTitle('2026-12'), 'Release notes · December 2026');
  });
});

describe('Confluence client', () => {
  const fakeRequest = (pages) => {
    const calls = [];
    const request = async (target, init = {}) => {
      const url = target.value;
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
      if (url.includes('/spaces?')) return json({ results: [{ id: '77', key: 'MKT', name: 'Marketing' }] });
      if (url.includes('/pages?')) return json({ results: pages });
      if (url.includes('body-format=storage')) return json({ id: '9', title: 'T', version: { number: 4 }, body: { storage: { value: '<p>old</p>' } }, _links: { base: 'https://s.atlassian.net/wiki', webui: '/spaces/MKT/pages/9' } });
      if (init.method === 'PUT') return json({ id: '9', _links: { base: 'https://s.atlassian.net/wiki', webui: '/spaces/MKT/pages/9' } });
      return json({ id: '10', _links: { base: 'https://s.atlassian.net/wiki', webui: '/spaces/MKT/pages/10' } });
    };
    return { request, calls };
  };

  it('creates the page when missing', async () => {
    const { request, calls } = fakeRequest([]);
    const out = await createConfluenceClient(request).publishSection({ spaceKey: 'MKT', title: 'T', section: '<h2>x</h2>' });
    assert.deepEqual(out, { status: 'drafted', pageTitle: 'T', url: 'https://s.atlassian.net/wiki/spaces/MKT/pages/10' });
    const post = calls.find((c) => c.method === 'POST');
    assert.deepEqual(post.body, { spaceId: '77', status: 'current', title: 'T', body: { representation: 'storage', value: '<h2>x</h2>' } });
    assert.match(calls[0].url, /keys=MKT/);
    assert.match(calls[1].url, /space-id=77&title=T/);
  });

  it('appends to an existing page with the next version number', async () => {
    const { request, calls } = fakeRequest([{ id: '9', title: 'T' }]);
    const out = await createConfluenceClient(request).publishSection({ spaceKey: 'MKT', title: 'T', section: '<h2>x</h2>' });
    assert.equal(out.status, 'updated');
    assert.equal(out.url, 'https://s.atlassian.net/wiki/spaces/MKT/pages/9');
    const put = calls.find((c) => c.method === 'PUT');
    assert.equal(put.body.version.number, 5);
    assert.equal(put.body.body.value, '<p>old</p><h2>x</h2>');
    assert.equal(put.body.body.representation, 'storage');
  });

  it('only matches the exact title and lists spaces', async () => {
    const { request, calls } = fakeRequest([{ id: '5', title: 'T (copy)' }]);
    const out = await createConfluenceClient(request).publishSection({ spaceKey: 'MKT', title: 'T', section: 's' });
    assert.equal(out.status, 'drafted');
    assert.ok(calls.some((c) => c.method === 'POST'));
    assert.deepEqual(await createConfluenceClient(request).listSpaces(), [{ key: 'MKT', name: 'Marketing' }]);
  });

  it('throws for an unknown space', async () => {
    const request = async () => json({ results: [] });
    await assert.rejects(createConfluenceClient(request).publishSection({ spaceKey: 'NOPE', title: 'T', section: 's' }), /NOPE/);
  });
});

describe('runMarketingRoute', () => {
  it('skips without a space, reports failures and never throws', async () => {
    const publish = async () => assert.fail('not called');
    assert.deepEqual(await runMarketingRoute({ spaceKey: '', month: '2026-12', publish, section: 's' }), {
      status: 'skipped', pageTitle: 'Release notes · December 2026', url: null, reason: 'No Confluence space set',
    });
    const failed = await runMarketingRoute({ spaceKey: 'MKT', month: '2026-12', section: 's', publish: async () => { throw new Error('HTTP 403'); } });
    assert.deepEqual([failed.status, failed.reason, failed.url], ['failed', 'HTTP 403', null]);
  });
});

describe('organization field lookup', () => {
  it('caches the field id in KVS and looks it up again when missing', async () => {
    const store = createFakeStore();
    let lookups = 0;
    const request = async () => (lookups++, json([{ id: 'customfield_10002', schema: { custom: 'com.atlassian.servicedesk:sd-customer-organizations' } }]));
    const jira = createJiraClient(request, store);
    assert.equal(await jira.getOrganizationFieldId(), 'customfield_10002');
    assert.equal(await jira.getOrganizationFieldId(), 'customfield_10002');
    assert.equal(lookups, 1);
    assert.equal(store.data.get('org-field-id'), 'customfield_10002');
    store.data.delete('org-field-id');
    await jira.getOrganizationFieldId();
    assert.equal(lookups, 2);
  });

  it('maps the organization when reading a request', async () => {
    const desk = json({ reporter: { displayName: 'Ada' }, createdDate: { iso8601: 'T' }, requestFieldValues: [] });
    const jira = { getIssue: async (key, fields) => ({ fields: { [fields[0]]: [{ id: '1', name: 'Acme Corp' }] } }) };
    const info = await createJsmClient(jira, async () => desk).getRequestInfo('HELP-1', 'customfield_10002');
    assert.equal(info.organization, 'Acme Corp');
    assert.equal((await createJsmClient(jira, async () => desk).getRequestInfo('HELP-1')).organization, null);
    const failing = { getIssue: async () => { throw new Error('boom'); } };
    assert.equal((await createJsmClient(failing, async () => desk).getRequestInfo('HELP-1', 'customfield_10002')).organization, null);
  });
});

describe('route assembly in runBroadcast', () => {
  const withSpace = async (deps, key = 'MKT') => deps.ledger.saveSettings({ confluenceSpaceKey: key });

  it('builds all four routes and stores them on the ship event', async () => {
    const deps = createBroadcastDeps({ requestKeys: ['HELP-1', 'HELP-2', 'HELP-3'], orgs: { 'HELP-1': 'Acme Corp', 'HELP-2': 'Acme Corp' }, failOn: ['HELP-3'] });
    await withSpace(deps);
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    const { routes } = result;
    assert.deepEqual(routes.support, { customersNotified: 2, failed: 1 });
    assert.deepEqual(routes.sales.accounts, [{ name: 'Acme Corp', requests: 2 }]);
    assert.equal(routes.sales.individuals, 1);
    assert.equal(routes.sales.note, 'CSV export is live (LOOP-7). Accounts that asked: Acme Corp (2). Plus 1 individual customer.');
    assert.deepEqual(routes.marketing, { status: 'drafted', pageTitle: 'Release notes · December 2026', url: 'https://x.atlassian.net/wiki/spaces/MKT/pages/1' });
    assert.deepEqual(routes.finance, { month: '2026-12', monthLabel: 'December' });

    const [section] = deps.calls.published;
    assert.equal(section.spaceKey, 'MKT');
    assert.match(section.section, /<h2>CSV export<\/h2>/);
    assert.match(section.section, /Requested by 3 customers across 1 account/);
    assert.match(section.section, /Built by Ada Lovelace/);

    const [stored] = await deps.ledger.listShipEventsByMonth('2026-12');
    assert.deepEqual(stored.routes, routes);
    assert.deepEqual(stored.accounts, ['Acme Corp']);
  });

  it('skips marketing without a space and fails softly when Confluence errors', async () => {
    const skipped = createBroadcastDeps();
    const a = await runBroadcast({ issueKey: 'LOOP-7' }, skipped);
    assert.deepEqual([a.routes.marketing.status, a.routes.marketing.reason], ['skipped', 'No Confluence space set']);
    assert.equal(skipped.calls.published.length, 0);

    const broken = createBroadcastDeps({ confluence: { publishSection: async () => { throw new Error('HTTP 401'); } } });
    await withSpace(broken);
    const b = await runBroadcast({ issueKey: 'LOOP-7' }, broken);
    assert.equal(b.status, 'sent');
    assert.deepEqual([b.routes.marketing.status, b.routes.marketing.reason], ['failed', 'HTTP 401']);
  });

  it('still ships when the org field cannot be resolved', async () => {
    const deps = createBroadcastDeps();
    deps.jira.getOrganizationFieldId = async () => { throw new Error('403'); };
    const result = await runBroadcast({ issueKey: 'LOOP-7' }, deps);
    assert.equal(result.status, 'sent');
    assert.equal(result.routes.sales.individuals, 2);
  });

  it('exposes accounts, individuals and stored routes through the resolvers', async () => {
    const deps = createBroadcastDeps({ orgs: { 'HELP-1': 'Acme Corp' } });
    await withSpace(deps);
    const before = await issueDemand('LOOP-7', deps);
    assert.deepEqual([before.accounts, before.individuals, before.routes], [[{ name: 'Acme Corp', requests: 1 }], 1, null]);
    const out = await ship({ issueKey: 'LOOP-7' }, deps);
    assert.equal(out.routes.marketing.status, 'drafted');
    const after = await issueDemand('LOOP-7', deps);
    assert.deepEqual(after.routes, out.routes);
  });
});

describe('setup, board and wrapped additions', () => {
  it('lists spaces in getSetup and returns [] on error', async () => {
    const deps = createBroadcastDeps();
    deps.jira.listProjects = async () => [];
    deps.confluence = { listSpaces: async () => [{ key: 'MKT', name: 'Marketing', extra: 1 }] };
    assert.deepEqual((await getSetup(deps)).spaces, [{ key: 'MKT', name: 'Marketing' }]);
    deps.confluence = { listSpaces: async () => { throw new Error('no scope'); } };
    assert.deepEqual((await getSetup(deps)).spaces, []);
  });

  it('counts distinct accounts per feature on the board', async () => {
    const deps = createBroadcastDeps();
    deps.jira.searchIssues = async () => [await deps.jira.getIssue()];
    deps.jsm.listUnlinkedRequests = async () => [];
    deps.jsm.listRequestInfo = async () =>
      new Map([['HELP-1', { customerName: 'A', createdAt: '2026-11-04', organization: 'Acme Corp' }], ['HELP-2', { customerName: 'B', createdAt: '2026-11-04', organization: 'acme corp' }]]);
    const board = await demandBoard(deps);
    assert.equal(board.features[0].accounts, 1);
  });

  it('counts distinct notified accounts for Wrapped and tolerates old events', () => {
    const events = [
      { status: 'sent', accounts: ['Acme Corp', 'Globex'] },
      { status: 'partial', accounts: ['acme corp'] },
      { status: 'failed', accounts: ['Ignored'] },
      { status: 'sent' },
    ];
    assert.equal(accountsUnblocked(events), 2);
    assert.equal(accountsUnblocked([]), 0);
  });
});
