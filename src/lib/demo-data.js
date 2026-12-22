import { computeBoardMetrics } from './metrics.js';
import { releasePageTitle } from './confluence.js';
import { accountNamesForEvent, buildFinanceRoute, buildSalesRoute, buildSupportRoute } from './routes.js';
import { withSuggestions } from './match.js';
import { aggregateWrapped, monthLabel, monthOf, preferReplyQuote, wholeDaysBetween } from './wrapped.js';

// A realistic fake startup, "Loopwise", so the app can be shown without any Jira data.
// Everything is generated relative to `now`, so the demo always has fresh dates.

export const DEMO_COMPANY = 'Loopwise';
const DAY_MS = 86_400_000;

const BUILDERS = [
  { accountId: 'demo-priya', displayName: 'Priya Nair' },
  { accountId: 'demo-tomas', displayName: 'Tomas Berg' },
  { accountId: 'demo-mei', displayName: 'Mei Tanaka' },
  { accountId: 'demo-jonas', displayName: 'Jonas Weber' },
];

const CUSTOMERS = [
  'Grace Hopper', 'Alan Turing', 'Margaret Hamilton', 'Linus Reyes', 'Ada Okafor', 'Sofia Marin',
  'Daniel Cho', 'Amara Nwosu', 'Lucas Ferreira', 'Hannah Schmidt', 'Omar Haddad', 'Chloe Martin',
  'Ravi Patel', 'Elena Petrova', 'Noah Johansson', 'Yuki Sato', 'Isabella Rossi', 'Mateo Garcia',
  'Zainab Bello', 'Oliver Grant', 'Priscilla Wong', 'Tariq Aziz', 'Freya Lindqvist', 'Samuel Adeyemi',
  'Camille Dubois', 'Kenji Watanabe', 'Leila Karimi', 'Henrik Olsen', 'Aisha Rahman', 'Victor Moreau',
];

// The JSM Organization of each customer above (same order); null = an individual customer.
const CUSTOMER_ORGS = [
  'Acme Corp', 'Acme Corp', 'Acme Corp', 'Globex', 'Globex', 'Initech', null, null, 'Soylent Co', 'Soylent Co',
  'Globex', null, 'Acme Corp', 'Initech', 'Umbrella Labs', 'Umbrella Labs', 'Hooli', null, 'Hooli', 'Initech',
  'Stark Industries', null, 'Wayne Logistics', 'Wayne Logistics', 'Acme Corp', 'Globex', null, 'Soylent Co', 'Stark Industries', 'Umbrella Labs',
];
const orgOf = (name) => CUSTOMER_ORGS[CUSTOMERS.indexOf(name)] ?? null;

// Board features, most wanted first. The first one is deliberately long to test truncation.
const BOARD = [
  {
    issueKey: 'LOOP-31', statusCategory: 'new', count: 8, optedOutIndex: 2,
    summary: 'Scheduled CSV and PDF exports of any dashboard, delivered to your whole team inbox every Monday morning',
    words: ['Let me export our dashboards to CSV for the monthly board pack.', 'We need a PDF of the weekly dashboard emailed to our CFO.', 'Please add scheduled exports, I copy numbers into slides by hand every Monday.', 'Can we download the charts as CSV? Our auditor asks for it every quarter.'],
  },
  {
    issueKey: 'LOOP-28', statusCategory: 'indeterminate', count: 5,
    summary: 'Workspace-wide search',
    words: ['I cannot find old reports, a search box across the whole workspace would save me hours.', 'Search for dashboards by name please.', 'Is there a way to search comments? We lose decisions in long threads.'],
  },
  {
    issueKey: 'LOOP-25', statusCategory: 'indeterminate', count: 3,
    summary: 'Zapier integration',
    words: ['We run everything through Zapier, a Loopwise trigger would unlock our whole flow.', 'Need a Zapier connection to push new signups into our CRM.'],
  },
  {
    issueKey: 'LOOP-22', statusCategory: 'new', count: 2,
    summary: 'Custom brand colors',
    words: ['Our dashboards should match our brand colours when we share them with clients.'],
  },
  {
    issueKey: 'LOOP-17', statusCategory: 'done', count: 4, builders: [0, 1], day: 4,
    summary: 'Dark mode',
    words: ['Dark mode please, my eyes hurt during night shifts.', 'Would love a dark theme for late evening check-ins.', 'The white background is blinding on our ops wall screen.'],
    notified: 4,
  },
  {
    issueKey: 'LOOP-14', statusCategory: 'done', count: 2, builders: [2], day: 8,
    summary: 'Slack alerts for failed syncs',
    words: ['We only notice failed syncs a day later. A Slack alert would fix that.', 'Send failed sync alerts to Slack, email gets buried.'],
    notified: 1,
  },
];

// Requests nobody has linked yet. Suggestions are computed by the real matcher (src/lib/match.js):
// three clear matches, one medium, two with nothing close.
const UNLINKED = [
  'Can I download my dashboards as a spreadsheet?',
  'Slack notifications when a sync fails would save us',
  'Does Loopwise have a Zapier integration for our CRM?',
  'Can I search through comments on old reports?',
  'The weekly summary email lands in spam for half my team.',
  'Please add a Postgres connector.',
];

const OLDER_HISTORY = [
  { issueKey: 'LOOP-11', summary: 'Saved filters', monthsBack: 1, day: 24, builders: [1, 2], customers: 3, words: 'I rebuild the same filter every morning, let me save it.' },
  { issueKey: 'LOOP-9', summary: 'Team roles and permissions', monthsBack: 1, day: 12, builders: [0, 3], customers: 5, words: 'We need viewer-only access for our clients.' },
  { issueKey: 'LOOP-8', summary: 'Public API tokens', monthsBack: 1, day: 4, builders: [3], customers: 2, words: 'Our data team wants API access to pull the numbers themselves.' },
  { issueKey: 'LOOP-5', summary: 'Single sign-on with Google', monthsBack: 2, day: 22, builders: [0], customers: 3, words: 'Everyone logs in with Google already, please let us do the same.' },
  { issueKey: 'LOOP-3', summary: 'Mobile layout for the dashboard', monthsBack: 2, day: 9, builders: [2, 3], customers: 4, words: 'I check the numbers on my phone and it is unreadable.' },
];

const REPLY_TEXT = [
  { monthsBack: 0, feature: 'LOOP-17', customer: 'Ada Okafor', text: 'Dark mode is perfect, the night shift thanks you. Honestly could not believe you actually built it.' },
  { monthsBack: 1, feature: 'LOOP-9', customer: 'Hannah Schmidt', text: 'Roles landed right when we onboarded two new clients. Thank you for listening.' },
  { monthsBack: 2, feature: 'LOOP-5', customer: 'Mateo Garcia', text: 'Google sign-in saved us a dozen password resets already. You people actually read our requests!' },
];

const at = (now, daysAgo, hour = 9) => {
  const date = new Date(now.getTime() - daysAgo * DAY_MS);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
};

const monthDate = (now, monthsBack, day) => {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, day, 10));
  return date > now ? new Date(now.getTime() - 3_600_000) : date;
};

/** Everything the demo shows, as backend-shaped data, built once per call from `now`. */
export function buildDemo(now = new Date()) {
  let customerIndex = 0;
  const nextCustomer = () => CUSTOMERS[customerIndex++ % CUSTOMERS.length];
  let requestNumber = 1;

  // Board features with their linked requests, plus the ledger events of the shipped ones.
  const boardEvents = [];
  const features = BOARD.map((feature) => {
    const requests = Array.from({ length: feature.count }, (_, i) => ({
      key: `HELP-${requestNumber++}`,
      customer: nextCustomer(),
      organization: null,
      summary: feature.words[i % feature.words.length],
      createdAt: at(now, 9 + ((requestNumber * 7) % 38)).toISOString(),
    }));
    requests.forEach((request) => { request.organization = orgOf(request.customer); });
    // One customer of the most wanted feature has opted out of "shipped" messages.
    if (feature.optedOutIndex !== undefined) requests[feature.optedOutIndex].optedOut = true;
    if (feature.statusCategory === 'done') {
      const shippedAt = monthDate(now, 0, feature.day);
      const notified = requests.slice(0, feature.notified);
      boardEvents.push({
        issueKey: feature.issueKey,
        summary: feature.summary,
        shippedAt: shippedAt.toISOString(),
        month: monthOf(shippedAt),
        builders: feature.builders.map((i) => BUILDERS[i].accountId),
        requestKeys: notified.map((r) => r.key),
        requestedDates: notified.map((r) => r.createdAt),
        customersNotified: notified.length,
        customerNames: notified.map((r) => r.customer),
        accounts: accountNamesForEvent(notified),
        status: notified.length === requests.length ? 'sent' : 'partial',
        quote: { text: notified[0].summary, customerName: notified[0].customer },
      });
    }
    return {
      issueKey: feature.issueKey,
      summary: feature.summary,
      statusCategory: feature.statusCategory,
      customerCount: requests.length,
      accountCount: new Set(requests.map((r) => r.organization).filter(Boolean)).size,
      requestKeys: requests.map((r) => r.key),
      requests,
      notifiedKeys: boardEvents.find((e) => e.issueKey === feature.issueKey)?.requestKeys ?? [],
    };
  });

  // Requests nobody has linked yet.
  const unlinked = UNLINKED.map((summary, i) => ({
    key: `HELP-${requestNumber++}`,
    summary,
    reporter: nextCustomer(),
    createdAt: at(now, 1 + i * 3).toISOString(),
  }));

  // Older months of ship history.
  const historyEvents = OLDER_HISTORY.map((entry) => {
    const shippedAt = monthDate(now, entry.monthsBack, entry.day);
    const customers = Array.from({ length: entry.customers }, (_, i) => ({
      name: CUSTOMERS[(entry.customers * 5 + i * 3 + entry.day) % CUSTOMERS.length],
      requestedAt: new Date(shippedAt.getTime() - (6 + i * 4 + entry.customers) * DAY_MS).toISOString(),
    }));
    return {
      issueKey: entry.issueKey,
      summary: entry.summary,
      shippedAt: shippedAt.toISOString(),
      month: monthOf(shippedAt),
      builders: entry.builders.map((i) => BUILDERS[i].accountId),
      requestKeys: customers.map((_, i) => `HELP-${100 + i}`),
      requestedDates: customers.map((c) => c.requestedAt),
      customersNotified: customers.length,
      customerNames: customers.map((c) => c.name),
      accounts: accountNamesForEvent(customers.map((c) => ({ organization: orgOf(c.name) }))),
      status: 'sent',
      quote: { text: entry.words, customerName: customers[0].name },
    };
  });

  const reactions = REPLY_TEXT.map((reply, i) => ({
    featureKey: reply.feature,
    requestKey: `HELP-${200 + i}`,
    customer: reply.customer,
    text: reply.text,
    at: monthDate(now, reply.monthsBack, 27 - i).toISOString(),
  }));

  const events = [...boardEvents, ...historyEvents];
  const ranked = features.map(({ requests: _requests, notifiedKeys: _notified, ...rest }) => rest);
  const metrics = computeBoardMetrics(
    features.map((f) => ({ shipped: f.statusCategory === 'done', requests: f.requests, notifiedKeys: f.notifiedKeys })),
    now,
  );
  return { features, ranked, unlinked, events, reactions, builders: BUILDERS, metrics };
}

/** Backend-shaped data for the demo issue panel: always the most wanted feature, with the real key echoed. */
export function demoIssueDemand(issueKey, now = new Date()) {
  const demo = buildDemo(now);
  const [top] = [...demo.features].sort((a, b) => b.requests.length - a.requests.length);
  return {
    issueKey,
    summary: top.summary,
    customers: top.requests.map((r) => ({
      key: r.key, summary: r.summary, customerName: r.customer, requestedAt: r.createdAt, organization: r.organization,
      optedOut: r.optedOut === true, daysWaited: wholeDaysBetween(r.createdAt, now.toISOString()) ?? 0,
    })),
    shipped: false,
    ready: false,
    lastEvent: null,
    reactions: demo.reactions,
  };
}

/**
 * Simulated runBroadcast result: opted-out and held-back requests are skipped, everyone else is sent
 * except one closed request. Nothing is stored.
 */
export function demoShip(issueKey, now = new Date(), exclude = []) {
  const { customers, summary } = demoIssueDemand(issueKey, now);
  const held = new Set(exclude);
  const reasonOf = (c) => (c.optedOut ? 'Customer opted out' : held.has(c.key) ? 'Held back' : null);
  const sendable = customers.filter((c) => !reasonOf(c));
  const failedKey = sendable.length > 1 ? sendable.at(-1).key : null;
  const results = customers.map((c) => {
    const base = { requestKey: c.key, customerName: c.customerName };
    if (reasonOf(c)) return { ...base, status: 'skipped', error: reasonOf(c) };
    return c.key === failedKey ? { ...base, status: 'failed', error: 'Request is closed for comments' } : { ...base, status: 'sent' };
  });
  const sent = results.filter((r) => r.status === 'sent').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const month = monthOf(now);
  const routes = {
    support: buildSupportRoute({ customersNotified: sent, failed }),
    sales: buildSalesRoute({ summary, issueKey, requests: customers.map((c) => ({ organization: c.organization })) }),
    marketing: { status: 'drafted', pageTitle: releasePageTitle(month), url: '#demo' },
    finance: buildFinanceRoute(month),
  };
  return { status: failed ? 'partial' : 'sent', event: { customersNotified: sent }, results, routes };
}

/** Features the matcher may suggest in the demo: every board feature (shipped ones are this month's). */
export const demoCandidates = (demo) =>
  demo.features.map((f) => ({ issueKey: f.issueKey, summary: f.summary, description: '', shipped: f.statusCategory === 'done' }));

export const demoBoard = (now = new Date()) => {
  const demo = buildDemo(now);
  const unlinked = withSuggestions(demo.unlinked, demoCandidates(demo));
  return { ranked: demo.ranked, unlinked, metrics: demo.metrics };
};

/** Snapshot-shaped Wrapped data for one month, built with the real aggregation code. */
export function demoSnapshot(month, now = new Date()) {
  const demo = buildDemo(now);
  const recap = aggregateWrapped(demo.events.filter((e) => e.month === month), month);
  const reactions = demo.reactions.filter((r) => r.at.slice(0, 7) === month);
  const names = new Map(demo.builders.map((b) => [b.accountId, b.displayName]));
  return {
    ...recap,
    quote: preferReplyQuote(recap.quote, reactions),
    builders: recap.builders.map((b) => ({ ...b, displayName: names.get(b.accountId) ?? 'A teammate' })),
    monthLabel: monthLabel(month),
    companyName: DEMO_COMPANY,
    generatedAt: now.toISOString(),
  };
}
