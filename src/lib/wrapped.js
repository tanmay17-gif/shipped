const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const isMonth = (value) => typeof value === 'string' && MONTH.test(value);

/** "2026-12" for a Date (UTC, so the month never depends on the function's timezone). */
export const monthOf = (date) => date.toISOString().slice(0, 7);

/** The month of `date` and the `count - 1` before it, newest first. */
export function recentMonths(date, count) {
  return Array.from({ length: count }, (_, back) =>
    monthOf(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1))),
  );
}

export function monthLabel(month) {
  return new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
}

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Merges every ship event of one issue, so a forced resend never counts a feature twice.
 * Customers are matched case-insensitively by name; failed events reached nobody and are skipped.
 */
function mergeByIssue(events) {
  const merged = new Map();
  for (const event of events) {
    if (event.status === 'failed') continue;
    const feature = merged.get(event.issueKey) ?? {
      issueKey: event.issueKey,
      summary: event.summary,
      shippedAt: event.shippedAt,
      builders: new Set(),
      customers: new Map(),
      quote: null,
    };
    event.builders.forEach((accountId) => feature.builders.add(accountId));
    event.customerNames.forEach((name) => feature.customers.set(name.trim().toLowerCase(), name.trim()));
    feature.quote ??= event.quote ?? null;
    if (event.shippedAt > feature.shippedAt) feature.shippedAt = event.shippedAt;
    merged.set(event.issueKey, feature);
  }
  return [...merged.values()].filter((feature) => feature.customers.size > 0);
}

/** Most customers first; ties go to the more recent ship, then the lower issue key. */
const byDemand = (a, b) =>
  b.customers.size - a.customers.size || compareText(b.shippedAt, a.shippedAt) || compareText(a.issueKey, b.issueKey);

function rankBuilders(features) {
  const stats = new Map();
  for (const feature of features) {
    for (const accountId of feature.builders) {
      const entry = stats.get(accountId) ?? { accountId, featuresShipped: 0, customersReached: 0 };
      entry.featuresShipped += 1;
      entry.customersReached += feature.customers.size;
      stats.set(accountId, entry);
    }
  }
  return [...stats.values()].sort(
    (a, b) =>
      b.featuresShipped - a.featuresShipped ||
      b.customersReached - a.customersReached ||
      compareText(a.accountId, b.accountId),
  );
}

/** Distinct accounts (organizations) notified across the events; old events without `accounts` count as none. */
export function accountsUnblocked(events) {
  const names = new Set();
  for (const event of events) {
    if (event.status === 'failed') continue;
    for (const name of event.accounts ?? []) names.add(String(name).trim().toLowerCase());
  }
  names.delete('');
  return names.size;
}

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to`; null when either date is missing or invalid. Never negative. */
export function wholeDaysBetween(from, to) {
  const start = Date.parse(from);
  const end = Date.parse(to);
  return Number.isNaN(start) || Number.isNaN(end) ? null : Math.max(0, Math.floor((end - start) / DAY_MS));
}

/**
 * Average whole days from request creation to ship date over the customers notified.
 * Old events without `requestedDates` are skipped; a forced resend counts each request once.
 * Null when no notified customer has a known request date.
 */
export function avgDaysToClose(events) {
  const days = new Map();
  for (const event of [...events].sort((a, b) => compareText(a.shippedAt, b.shippedAt))) {
    if (event.status === 'failed') continue;
    (event.requestKeys ?? []).forEach((requestKey, index) => {
      const id = `${event.issueKey}:${requestKey}`;
      const value = wholeDaysBetween(event.requestedDates?.[index], event.shippedAt);
      if (value !== null && !days.has(id)) days.set(id, value);
    });
  }
  if (days.size === 0) return null;
  return Math.round([...days.values()].reduce((sum, value) => sum + value, 0) / days.size);
}

/** A customer reply (newest first in `reactions`) beats a request summary as the Wrapped quote. */
export function preferReplyQuote(requestQuote, reactions) {
  const [reply] = reactions ?? [];
  if (reply) return { text: reply.text, customerName: reply.customer, kind: 'reply' };
  return requestQuote ? { ...requestQuote, kind: 'request' } : null;
}

/**
 * Turns a month of ship events into the numbers the Wrapped slides show.
 * Pure: no storage, no clock, so the same events always give the same recap.
 */
export function aggregateWrapped(events, month) {
  const features = mergeByIssue(events);
  const customers = new Map(features.flatMap((feature) => [...feature.customers]));
  const top = [...features].sort(byDemand)[0];

  return {
    month,
    featuresShipped: features.length,
    customersReached: customers.size,
    accountsUnblocked: accountsUnblocked(events),
    customerNames: [...customers.values()],
    topFeature: top ? { issueKey: top.issueKey, summary: top.summary, customers: top.customers.size } : null,
    builders: rankBuilders(features),
    quote: top?.quote ?? features.find((feature) => feature.quote)?.quote ?? null,
    avgDaysToClose: avgDaysToClose(events),
  };
}

/** What the share page shows before anything has shipped in a month. */
export const emptySnapshot = (month) => ({
  ...aggregateWrapped([], month),
  monthLabel: monthLabel(month),
  companyName: '',
  generatedAt: null,
});
