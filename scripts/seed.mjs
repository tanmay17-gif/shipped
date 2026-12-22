#!/usr/bin/env node
// Demo-data seeder for "Shipped". Node 22+, no dependencies.
// Usage: see scripts/README.md  (node scripts/seed.mjs [--reset] [--yes])
import readline from 'node:readline/promises';
import { LABEL, customers as CUSTOMERS, features as FEATURES, requests as REQUESTS } from './data.mjs';

const args = new Set(process.argv.slice(2));
const RESET = args.has('--reset');
const YES = args.has('--yes');

const USAGE = `
Shipped demo seeder

Required environment variables:
  ATLASSIAN_SITE        e.g. yoursite.atlassian.net
  ATLASSIAN_EMAIL       Atlassian account email (must be admin / JSM agent)
  ATLASSIAN_API_TOKEN   API token from https://id.atlassian.com/manage-profile/security/api-tokens
Optional:
  DEV_PROJECT_KEY       Jira Software project key   (default LOOP)
  JSM_PROJECT_KEY       Jira Service Management key (default HELP)
  DEMO_EMAIL            your own email; one customer becomes name+loopwise@domain

Usage:
  node scripts/seed.mjs            create demo data (idempotent)
  node scripts/seed.mjs --reset    delete everything labelled "${LABEL}" (asks first)
  node scripts/seed.mjs --reset --yes   ...without the prompt
`;

const env = process.env;
const missing = ['ATLASSIAN_SITE', 'ATLASSIAN_EMAIL', 'ATLASSIAN_API_TOKEN'].filter((k) => !env[k]);
if (missing.length) {
  console.error(`Missing environment variable(s): ${missing.join(', ')}\n${USAGE}`);
  process.exit(1);
}

const SITE = env.ATLASSIAN_SITE.replace(/^https?:\/\//, '').replace(/\/+$/, '');
const DEV = env.DEV_PROJECT_KEY || 'LOOP';
const JSM = env.JSM_PROJECT_KEY || 'HELP';
const BASE = `https://${SITE}`;
const AUTH = 'Basic ' + Buffer.from(`${env.ATLASSIAN_EMAIL}:${env.ATLASSIAN_API_TOKEN}`).toString('base64');

// ---------- HTTP ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ApiError extends Error {
  constructor(method, path, status, body) {
    super(`${method} ${path} -> ${status}: ${typeof body === 'string' ? body.slice(0, 400) : JSON.stringify(body).slice(0, 400)}`);
    this.status = status;
    this.body = body;
  }
}

async function api(method, path, body, { headers = {}, allow = [] } = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    let res;
    try {
      res = await fetch(BASE + path, {
        method,
        headers: {
          Authorization: AUTH,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      if (attempt < 5) { await sleep(1000 * (attempt + 1)); continue; }
      throw new Error(`Network error calling ${method} ${path}: ${e.message}`);
    }
    if (res.status === 429 || res.status === 503) {
      const wait = (Number(res.headers.get('retry-after')) || 2 ** attempt) * 1000;
      console.log(`    rate limited (${res.status}), waiting ${Math.round(wait / 1000)}s...`);
      await sleep(wait + Math.random() * 300);
      continue;
    }
    const text = await res.text();
    let data = text;
    try { data = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    if (res.ok || allow.includes(res.status)) return { status: res.status, data };
    if (res.status === 401) throw new Error('Authentication failed (401). Check ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN.');
    throw new ApiError(method, path, res.status, data);
  }
  throw new Error(`Gave up on ${method} ${path} after repeated rate limiting.`);
}

// Small-concurrency map.
async function pmap(items, fn, concurrency = 3) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) { const n = i++; out[n] = await fn(items[n], n); }
  }));
  return out;
}

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const step = (n, t) => console.log(`\n[${n}] ${t}`);

// ---------- JQL search (new enhanced endpoint, token pagination) ----------
async function searchIssues(jql, fields = ['summary', 'labels']) {
  const all = [];
  let nextPageToken;
  do {
    const { data } = await api('POST', '/rest/api/3/search/jql', { jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) });
    all.push(...(data.issues || []));
    nextPageToken = data.nextPageToken;
  } while (nextPageToken);
  return all;
}

// ---------- Project checks ----------
async function verifyProject(key, kind, expectedType) {
  const { status, data } = await api('GET', `/rest/api/3/project/${encodeURIComponent(key)}`, undefined, { allow: [404] });
  if (status === 404) {
    throw new Error(`Project ${key} not found on ${SITE}. Create a ${kind} project with key "${key}" first (or set ${kind.startsWith('Jira Service') ? 'JSM_PROJECT_KEY' : 'DEV_PROJECT_KEY'}).`);
  }
  console.log(`  ok: ${key} "${data.name}" (${data.projectTypeKey})`);
  if (expectedType && data.projectTypeKey !== expectedType) {
    console.log(`  warning: ${key} has type "${data.projectTypeKey}", expected "${expectedType}".`);
  }
  return data;
}

async function findServiceDesk() {
  let start = 0;
  for (;;) {
    const { data } = await api('GET', `/rest/servicedeskapi/servicedesk?start=${start}&limit=50`, undefined, {
      headers: { 'X-ExperimentalApi': 'opt-in' },
    });
    const hit = data.values.find((s) => s.projectKey === JSM);
    if (hit) return hit;
    if (data.isLastPage) break;
    start += data.size;
  }
  throw new Error(`No service desk found for project key ${JSM}. Is ${JSM} a Jira Service Management project?`);
}

async function pickRequestType(serviceDeskId) {
  const { data } = await api('GET', `/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype?limit=100`);
  const types = data.values || [];
  if (!types.length) throw new Error('Service desk has no request types.');
  const prefer = ['suggest', 'idea', 'feature', 'general', 'question', 'get it help', 'support'];
  for (const p of prefer) {
    const t = types.find((x) => x.name.toLowerCase().includes(p));
    if (t) return t;
  }
  return types[0];
}

// Find which fields the request type requires so we can supply summary/description by field id.
async function requestTypeFields(serviceDeskId, requestTypeId) {
  const { data } = await api('GET', `/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype/${requestTypeId}/field`);
  const fields = data.requestTypeFields || [];
  const ids = fields.map((f) => f.fieldId);
  const required = fields.filter((f) => f.required).map((f) => f.fieldId);
  const extra = required.filter((id) => !['summary', 'description'].includes(id));
  if (extra.length) console.log(`  warning: request type also requires: ${extra.join(', ')} (creation may fail; pick a simpler request type).`);
  return { hasDescription: ids.includes('description') };
}

// ---------- Reset ----------
async function reset(sd) {
  const jql = `labels = "${LABEL}" AND project in ("${DEV}", "${JSM}")`;
  const issues = await searchIssues(jql);
  console.log(`Found ${issues.length} issue(s) labelled "${LABEL}" in ${DEV}/${JSM}.`);
  const emails = CUSTOMERS.map(customerEmail);
  console.log(`Will also remove ${emails.length} demo customers from the ${JSM} service desk (their Atlassian accounts remain).`);
  if (!YES) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ans = (await rl.question(`Permanently delete these on ${SITE}? Type "yes" to continue: `)).trim().toLowerCase();
    rl.close();
    if (ans !== 'yes') { console.log('Aborted. Nothing deleted.'); return; }
  }
  // Delete links implicitly with the issues. Requests first, then features.
  let n = 0;
  await pmap(issues, async (i) => {
    await api('DELETE', `/rest/api/3/issue/${i.key}?deleteSubtasks=true`, undefined, { allow: [404] });
    console.log(`  deleted ${i.key} (${++n}/${issues.length})`);
  });
  const accountIds = [];
  await pmap(emails, async (email) => {
    const id = await findCustomerAccount(sd.id, email);
    if (id) accountIds.push(id);
  });
  if (accountIds.length) {
    await api('DELETE', `/rest/servicedeskapi/servicedesk/${sd.id}/customer`, { accountIds }, { allow: [404] });
    console.log(`  removed ${accountIds.length} customers from the service desk`);
  }
  console.log('\nReset complete.');
}

// ---------- Customers ----------
function customerEmail(c) {
  if (c.demo && env.DEMO_EMAIL) {
    const [local, domain] = env.DEMO_EMAIL.split('@');
    return `${local}+loopwise@${domain}`;
  }
  return c.email;
}

async function findCustomerAccount(serviceDeskId, email) {
  const { data } = await api('GET', `/rest/servicedeskapi/servicedesk/${serviceDeskId}/customer?query=${encodeURIComponent(email)}&limit=50`);
  const hit = (data.values || []).find((v) => (v.emailAddress || '').toLowerCase() === email.toLowerCase());
  return hit ? hit.accountId : null;
}

async function ensureCustomers(sd) {
  const accounts = {}; // customer id -> accountId
  await pmap(CUSTOMERS, async (c) => {
    const email = customerEmail(c);
    let accountId = await findCustomerAccount(sd.id, email);
    if (accountId) { console.log(`  = ${c.name} <${email}> (already on service desk)`); accounts[c.id] = accountId; return; }
    // Create (or fetch) the customer account, then add to the service desk.
    const res = await api('POST', '/rest/servicedeskapi/customer', { email, displayName: c.name }, { allow: [400, 409] });
    accountId = res.data?.accountId;
    if (!accountId) {
      // Account probably already exists on the site; try to resolve it via user search.
      const u = await api('GET', `/rest/api/3/user/search?query=${encodeURIComponent(email)}`);
      accountId = u.data?.[0]?.accountId;
    }
    if (!accountId) throw new Error(`Could not create or find customer ${email}: ${JSON.stringify(res.data).slice(0, 300)}`);
    await api('POST', `/rest/servicedeskapi/servicedesk/${sd.id}/customer`, { accountIds: [accountId] }, { allow: [204] });
    accounts[c.id] = accountId;
    console.log(`  + ${c.name} <${email}>`);
  });
  return accounts;
}

// ---------- Feature issues ----------
async function pickIssueType() {
  const { data } = await api('GET', `/rest/api/3/issue/createmeta/${DEV}/issuetypes`);
  const list = data.issueTypes || data.values || [];
  const t = list.find((x) => x.name === 'Story') || list.find((x) => x.name === 'Task') || list.find((x) => !x.subtask);
  if (!t) throw new Error(`No usable issue type in ${DEV}.`);
  if (t.name !== 'Story') console.log(`  note: no Story type in ${DEV}, using "${t.name}".`);
  return t;
}

async function ensureFeatures() {
  const existing = await searchIssues(`project = "${DEV}" AND labels = "${LABEL}"`);
  const bySummary = new Map(existing.map((i) => [i.fields.summary, i.key]));
  const type = await pickIssueType();
  const keys = {};
  for (const f of FEATURES) {
    if (bySummary.has(f.summary)) { keys[f.key] = bySummary.get(f.summary); console.log(`  = ${keys[f.key]} ${f.summary} (exists)`); continue; }
    const { data } = await api('POST', '/rest/api/3/issue', {
      fields: { project: { key: DEV }, issuetype: { id: type.id }, summary: f.summary, description: adf(f.description), labels: [LABEL] },
    });
    keys[f.key] = data.key;
    console.log(`  + ${data.key} ${f.summary}`);
  }
  return keys;
}

async function moveToDone(featureKeys) {
  for (const f of FEATURES.filter((x) => x.status === 'done')) {
    const key = featureKeys[f.key];
    const { data: cur } = await api('GET', `/rest/api/3/issue/${key}?fields=status`);
    if (cur.fields.status.statusCategory.key === 'done') { console.log(`  = ${key} already Done`); continue; }
    // Walk up to 3 transitions until a Done-category status is reached (workflows may need To Do -> In Progress -> Done).
    for (let hop = 0; hop < 3; hop++) {
      const { data } = await api('GET', `/rest/api/3/issue/${key}/transitions`);
      const t = data.transitions.find((x) => x.to.statusCategory.key === 'done')
        || data.transitions.find((x) => x.to.statusCategory.key === 'indeterminate');
      if (!t) { console.log(`  ! ${key}: no usable transition`); break; }
      await api('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
      if (t.to.statusCategory.key === 'done') { console.log(`  + ${key} -> ${t.to.name}`); break; }
    }
  }
}

// ---------- Requests ----------
async function ensureRequests(sd, accounts, featureKeys) {
  const existing = await searchIssues(`project = "${JSM}" AND labels = "${LABEL}"`, ['summary', 'labels', 'issuelinks']);
  const bySummary = new Map(existing.map((i) => [i.fields.summary, i]));
  const rt = await pickRequestType(sd.id);
  const { hasDescription } = await requestTypeFields(sd.id, rt.id);
  console.log(`  using request type "${rt.name}" (id ${rt.id})`);
  const results = [];
  let done = 0;
  await pmap(REQUESTS, async (r) => {
    let issue = bySummary.get(r.summary);
    let created = false;
    if (!issue) {
      const values = { summary: r.summary };
      if (hasDescription) values.description = r.description;
      const { data } = await api('POST', '/rest/servicedeskapi/request', {
        serviceDeskId: sd.id,
        requestTypeId: rt.id,
        raiseOnBehalfOf: accounts[r.by],
        requestFieldValues: values,
      });
      issue = { key: data.issueKey, fields: { issuelinks: [] } };
      created = true;
      // Request screens rarely expose labels, so tag via the Jira issue API.
      await api('PUT', `/rest/api/3/issue/${issue.key}`, { update: { labels: [{ add: LABEL }] } });
    }
    console.log(`  ${created ? '+' : '='} ${issue.key} ${r.summary} (${++done}/${REQUESTS.length})`);
    results.push({ r, issue });
  });
  return results;
}

// ---------- Links ----------
async function linkRequests(results, featureKeys) {
  let linked = 0, skipped = 0;
  await pmap(results, async ({ r, issue }) => {
    const featureKey = featureKeys[r.theme];
    const already = (issue.fields.issuelinks || []).some((l) => l.outwardIssue?.key === featureKey || l.inwardIssue?.key === featureKey);
    if (already) { skipped++; return; }
    await api('POST', '/rest/api/3/issueLink', {
      type: { name: 'Relates' },
      inwardIssue: { key: issue.key },
      outwardIssue: { key: featureKey },
    });
    linked++;
  });
  console.log(`  linked ${linked}, already linked ${skipped}`);
}

// ---------- Main ----------
async function main() {
  console.log(`Shipped seeder -> ${SITE} (dev ${DEV}, service desk ${JSM}) as ${env.ATLASSIAN_EMAIL}`);
  if (env.DEMO_EMAIL && !env.DEMO_EMAIL.includes('@')) throw new Error('DEMO_EMAIL must be a valid email address.');
  if (!env.DEMO_EMAIL) console.log('  (DEMO_EMAIL not set: no customer will receive real notifications)');

  step(1, 'Verifying projects');
  await verifyProject(DEV, 'Jira Software', 'software');
  await verifyProject(JSM, 'Jira Service Management', 'service_desk');
  const sd = await findServiceDesk();
  console.log(`  service desk id ${sd.id}`);

  if (RESET) { step('R', 'Reset'); await reset(sd); return; }

  step(2, `Creating ${CUSTOMERS.length} customers`);
  const accounts = await ensureCustomers(sd);
  step(3, `Creating ${FEATURES.length} feature issues in ${DEV}`);
  const featureKeys = await ensureFeatures();
  step(4, `Creating ${REQUESTS.length} customer requests in ${JSM}`);
  const results = await ensureRequests(sd, accounts, featureKeys);
  step(5, 'Linking requests to features (Relates)');
  await linkRequests(results, featureKeys);
  step(6, 'Moving older features to Done');
  await moveToDone(featureKeys);

  console.log(`\nDone. Open ${BASE}/jira/software/projects/${DEV}/boards to see the result.`);
  console.log(`Re-run any time; use --reset to remove everything labelled "${LABEL}".`);
}

main().catch((e) => { console.error(`\nError: ${e.message}`); process.exit(1); });
