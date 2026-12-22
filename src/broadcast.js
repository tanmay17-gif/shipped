import { mapSettled } from './lib/async.js';
import { buildReleaseSection, createConfluenceClient } from './lib/confluence.js';
import { adfToText, createJiraClient, linkedRequests } from './lib/jira.js';
import { createJsmClient } from './lib/jsm.js';
import { createLedger } from './lib/ledger.js';
import { buildThanksComment, customerFacts, renderShipMessage, renderThanksPreview } from './lib/message.js';
import { accountNamesForEvent, buildFinanceRoute, buildSalesRoute, buildSupportRoute, runMarketingRoute, skippedMarketing } from './lib/routes.js';
import { monthOf, recentMonths, wholeDaysBetween } from './lib/wrapped.js';

const ISSUE_FIELDS = ['summary', 'description', 'assignee', 'status', 'issuelinks'];
const CONCURRENCY = 5;

export function defaultDeps() {
  const jira = createJiraClient();
  return { ledger: createLedger(), jira, jsm: createJsmClient(jira), confluence: createConfluenceClient(), now: () => new Date() };
}

const errorText = (error) => (error instanceof Error ? error.message : String(error));

const buildersOf = (issue) => {
  const assignee = issue.fields.assignee;
  return assignee ? [{ accountId: assignee.accountId, displayName: assignee.displayName }] : [];
};

/** Reads the dev issue and the customer requests linked to it, with who asked and when. */
export async function loadDemand(issueKey, { jira, jsm, ledger }) {
  const [issue, settings] = await Promise.all([jira.getIssue(issueKey, ISSUE_FIELDS), ledger.getSettings()]);
  const requests = linkedRequests(issue, settings.jsmProjectKey);
  const orgFieldId = await jira.getOrganizationFieldId?.().catch(() => null);
  const infos = await mapSettled(requests, CONCURRENCY, (request) => jsm.getRequestInfo(request.key, orgFieldId ?? null));
  const linked = infos.map(({ item, value, error }) =>
    value
      ? { ...item, ...value, summary: value.summary || item.summary, organization: value.organization ?? null, optedOut: value.optedOut === true, lookupError: value.labelsUnknown ? 'Could not verify the opt-out label' : undefined }
      : { ...item, customerName: null, requestedAt: null, organization: null, optedOut: false, lookupError: errorText(error) },
  );
  return { issue, settings, linked, builders: buildersOf(issue) };
}

/** Every request ever notified for an issue (ship events, old and new). */
const notifiedBefore = (events) => new Set(events.flatMap((event) => event.notifiedKeys ?? event.requestKeys ?? []));

/**
 * Sends the "you asked, we built it" comment to the requests linked to a finished issue.
 * Idempotent per issue unless `force` is set. `exclude` holds requests back, opted-out customers are always
 * skipped, and a request is never notified twice: the first ship takes the issue lock, a forced re-ship
 * only reaches requests that were not notified yet (per-request claims make that safe under concurrency).
 * Failures are recorded per request in the ship event.
 */
export async function runBroadcast({ issueKey, force = false, exclude = [] }, deps = defaultDeps()) {
  const { ledger, jsm, jira, now } = deps;
  if (!force && (await ledger.isShipLocked(issueKey))) return { status: 'skipped', reason: 'already-shipped' };

  const { issue, settings, linked, builders } = await loadDemand(issueKey, deps);
  if (linked.length === 0) return { status: 'skipped', reason: 'no-linked-requests' };

  const held = new Set(exclude);
  const previous = notifiedBefore(await ledger.listShipEventsByIssue(issueKey));
  const facts = customerFacts(linked, now());
  const skipReason = (request) => {
    if (request.optedOut) return 'Customer opted out';
    if (held.has(request.key)) return 'Held back';
    if (previous.has(request.key)) return 'Already notified';
    return null;
  };
  const skippedResults = new Map(linked.filter(skipReason).map((request) => [request.key, { requestKey: request.key, customerName: request.customerName ?? null, status: 'skipped', error: skipReason(request) }]));
  const eligible = linked.filter((request) => !skippedResults.has(request.key));
  if (eligible.length === 0) return { status: 'skipped', reason: 'nothing-to-send', results: [...skippedResults.values()] };
  if (!(await ledger.claimShipLock(issueKey, { force }))) return { status: 'skipped', reason: 'already-shipped' };

  try {
    const featureSummary = issue.fields.summary;
    const sends = await mapSettled(eligible, CONCURRENCY, async (request) => {
      if (request.lookupError) throw new Error(request.lookupError);
      if (!(await ledger.claimNotify(issueKey, request.key))) return { request, duplicate: true };
      const own = facts.get(request.key);
      try {
        await jsm.addPublicComment(request.key, renderShipMessage({ settings, customerName: request.customerName, featureSummary, ...own }));
      } catch (error) {
        await ledger.releaseNotify(issueKey, request.key);
        throw error;
      }
      return { request };
    });

    const notified = sends.filter((send) => send.value && !send.value.duplicate).map((send) => send.value.request);
    for (const send of sends) {
      if (send.value?.duplicate) skippedResults.set(send.item.key, { requestKey: send.item.key, customerName: send.item.customerName ?? null, status: 'skipped', error: 'Already notified' });
    }
    const errors = sends.filter((send) => send.error).map(({ item, error }) => `${item.key}: ${errorText(error)}`);

    if (notified.length > 0) {
      try {
        await jira.addComment(issueKey, buildThanksComment({ settings, customerCount: notified.length, builders }));
      } catch (error) {
        errors.push(`Thank-you comment on ${issueKey}: ${errorText(error)}`);
      }
    }

    const shippedAt = now().toISOString();
    const month = monthOf(now());
    const failedCount = sends.filter((send) => send.error).length;
    const routes = await buildRoutes({ issue, issueKey, settings, linked, notified, failedCount, builders, month }, deps);
    const event = {
      issueKey,
      summary: featureSummary,
      shippedAt,
      month,
      builders: builders.map((builder) => builder.accountId),
      requestKeys: notified.map((request) => request.key),
      notifiedKeys: [...new Set([...previous, ...notified.map((request) => request.key)])],
      requestedDates: notified.map((request) => request.requestedAt ?? null),
      customersNotified: notified.length,
      customerNames: notified.map((request) => request.customerName),
      accounts: accountNamesForEvent(notified),
      routes,
      status: errors.length === 0 ? 'sent' : notified.length > 0 ? 'partial' : 'failed',
      errors,
      quote: notified.length > 0 ? { text: notified[0].summary, customerName: notified[0].customerName } : null,
    };
    await ledger.saveShipEvent(event);
    if (event.status === 'failed' && previous.size === 0) await ledger.releaseShipLock(issueKey);
    const sendResults = new Map(sends.map(({ item, value, error }) => [item.key, value && !value.duplicate
      ? { requestKey: item.key, customerName: item.customerName ?? null, status: 'sent' }
      : error ? { requestKey: item.key, customerName: item.customerName ?? null, status: 'failed', error: errorText(error) } : null]));
    const results = linked.map((request) => skippedResults.get(request.key) ?? sendResults.get(request.key));
    return { status: event.status, event, results, routes };
  } catch (error) {
    if (previous.size === 0) await ledger.releaseShipLock(issueKey);
    throw error;
  }
}

/** One display name per builder for the credit line; falls back to nothing when unknown. */
const builderNames = (builders) => builders.map((builder) => builder.displayName).filter(Boolean);

/**
 * Fans one ship out to every business team (see CONTRACT.md, "Delivery routes").
 * Support and Finance are plain data; Sales is a note; Marketing writes a Confluence page and never throws.
 */
export async function buildRoutes({ issue, issueKey, settings, linked, notified, failedCount, builders, month }, deps) {
  const summary = issue.fields.summary;
  const sales = buildSalesRoute({ summary, issueKey, requests: linked });
  let marketing;
  if (!settings.confluenceSpaceKey) marketing = skippedMarketing('No Confluence space set', month);
  else if (notified.length === 0) marketing = skippedMarketing('No customers were notified', month);
  else if (!deps.confluence) marketing = skippedMarketing('Confluence is not available', month);
  else {
    let reply = null;
    try {
      [reply] = await recentReactions(deps, issueKey);
    } catch {
      reply = null;
    }
    const quote = reply
      ? { text: reply.text, customer: reply.customer }
      : notified[0].summary ? { text: notified[0].summary, customer: notified[0].customerName } : null;
    const section = buildReleaseSection({
      summary,
      description: adfToText(issue.fields.description),
      customers: linked.length,
      accounts: sales.accounts.length,
      quote,
      builders: builderNames(builders),
    });
    marketing = await runMarketingRoute({ spaceKey: settings.confluenceSpaceKey, month, section, publish: (args) => deps.confluence.publishSection(args) });
  }
  return {
    support: buildSupportRoute({ customersNotified: notified.length, failed: failedCount }),
    sales,
    marketing,
    finance: buildFinanceRoute(month),
  };
}

/** What the issue panel shows before anything is sent. */
export async function previewBroadcast(issueKey, deps = defaultDeps()) {
  const { settings, linked, builders, issue } = await loadDemand(issueKey, deps);
  const [first] = linked;
  const facts = customerFacts(linked, deps.now());
  return {
    issueKey,
    customerCount: linked.length,
    customerName: first?.customerName ?? null,
    message: first
      ? renderShipMessage({ settings, customerName: first.customerName, featureSummary: issue.fields.summary, ...facts.get(first.key) })
      : null,
    thanks: renderThanksPreview({ settings, customerCount: linked.length, builders }),
  };
}

/** Customer replies for one feature from the last three months, newest first. */
async function recentReactions({ ledger, now }, issueKey) {
  const months = recentMonths(now(), 3);
  const lists = await Promise.all(months.map((month) => ledger.listReactions(month)));
  return lists.flat().filter((reaction) => reaction.featureKey === issueKey).sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** The panel's headline data: who asked for this issue, and whether it already shipped. */
export async function getIssueDemand(issueKey, deps = defaultDeps()) {
  const { issue, linked } = await loadDemand(issueKey, deps);
  const events = await deps.ledger.listShipEventsByIssue(issueKey);
  const lastEvent = events.sort((a, b) => (a.shippedAt < b.shippedAt ? 1 : -1))[0] ?? null;
  const reactions = await recentReactions(deps, issueKey);
  const shipped = await deps.ledger.isShipLocked(issueKey);
  return {
    issueKey,
    summary: issue.fields.summary,
    reactions,
    statusName: issue.fields.status?.name ?? null,
    statusCategory: issue.fields.status?.statusCategory?.key ?? null,
    customers: linked.map(({ key, summary, customerName, requestedAt, organization, optedOut }) => ({
      key, summary, customerName, requestedAt, organization: organization ?? null, optedOut: optedOut === true,
      daysWaited: wholeDaysBetween(requestedAt, deps.now().toISOString()) ?? 0,
    })),
    shipped,
    ready: issue.fields.status?.statusCategory?.key === 'done' && !shipped,
    lastEvent,
  };
}
