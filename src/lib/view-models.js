import { groupAccounts } from './accounts.js';

// Pure mappers from backend shapes to the shapes the Custom UIs expect (see CONTRACT.md).
// Every data response carries `demo`, passed in by the caller.

const CATEGORY_STATUS = { new: 'todo', indeterminate: 'inprogress', done: 'shipped' };

/** Settings as the UI sees them (internal flags like useLlm stay private). */
export function toSettings(settings) {
  const { devProjectKey, jsmProjectKey, companyName, messageTemplate, thankTemplate, demoMode, confluenceSpaceKey, autoSend } = settings;
  return { devProjectKey, jsmProjectKey, companyName, messageTemplate, thankTemplate, demoMode: demoMode === true, autoSend: autoSend === true, confluenceSpaceKey: confluenceSpaceKey ?? '' };
}

/** Settings + project list + Confluence spaces -> setup response. */
export function toSetup(settings, projects, spaces = []) {
  const demo = settings.demoMode === true;
  const configured = demo || Boolean(settings.devProjectKey && settings.jsmProjectKey);
  return {
    configured,
    setupNeeded: !configured,
    demo,
    settings: toSettings(settings),
    projects: (projects ?? []).map((p) => ({ key: p.key, name: p.name, type: p.projectTypeKey ?? null })),
    spaces: (spaces ?? []).map((space) => ({ key: space.key, name: space.name })),
  };
}

/** broadcast.getIssueDemand -> panel data. */
export function toIssueDemand(demand, demo = false) {
  const customers = demand.customers ?? [];
  const last = demand.lastEvent;
  const { accounts, individuals } = groupAccounts(customers);
  return {
    demo,
    issueKey: demand.issueKey,
    summary: demand.summary,
    count: customers.length,
    requests: customers.map((c) => ({
      requestKey: c.key,
      customerName: c.customerName,
      requestedOn: c.requestedAt,
      summary: c.summary,
      optedOut: c.optedOut === true,
      daysWaited: c.daysWaited ?? 0,
    })),
    accounts,
    individuals,
    routes: last?.routes ?? null,
    ready: demand.ready === true,
    shipped: demand.shipped && last ? { shippedAt: last.shippedAt, customersNotified: last.customersNotified } : null,
    reactions: (demand.reactions ?? []).map((r) => ({ customer: r.customer, text: r.text, at: r.at })),
  };
}

/** broadcast.previewBroadcast -> {message, customerName}. */
export function toPreview(preview, demo = false) {
  return { demo, message: preview.message ?? null, customerName: preview.customerName ?? null };
}

/** runBroadcast result -> shipNow response. */
export function toShipResult(result, demo = false) {
  if (result.status === 'skipped') {
    return { demo, status: 'skipped', reason: result.reason, customersNotified: 0, results: result.results ?? [], routes: null };
  }
  return {
    demo,
    status: result.status,
    customersNotified: result.event?.customersNotified ?? 0,
    results: result.results ?? [],
    routes: result.routes ?? null,
  };
}

export const statusFromCategory = (key) => CATEGORY_STATUS[key] ?? 'todo';

/** rankDemand output + unlinked requests + metrics -> board. */
export function toBoard(ranked, unlinked, metrics, demo = false) {
  const rows = unlinked.map((r) => ({
    requestKey: r.key,
    summary: r.summary,
    customerName: r.reporter,
    createdAt: r.createdAt,
    suggestion: r.suggestion ?? null,
  }));
  return {
    demo,
    features: ranked
      .map((f) => ({
        issueKey: f.issueKey,
        summary: f.summary,
        status: statusFromCategory(f.statusCategory),
        customers: f.customerCount,
        accounts: f.accountCount ?? 0,
      }))
      .sort((a, b) => b.customers - a.customers),
    unlinked: rows,
    suggestionsCount: rows.filter((r) => r.suggestion).length,
    metrics: {
      loopClosedRate: metrics?.loopClosedRate ?? null,
      customersWaiting: metrics?.customersWaiting ?? 0,
      avgDaysWaiting: metrics?.avgDaysWaiting ?? null,
      longestWaitDays: metrics?.longestWaitDays ?? null,
    },
  };
}

/** buildSnapshot output -> Wrapped UI data. */
export function toWrapped(snapshot, demo = false) {
  return {
    demo,
    month: snapshot.month,
    monthLabel: snapshot.monthLabel,
    featuresShipped: snapshot.featuresShipped,
    customersReached: snapshot.customersReached,
    accountsUnblocked: snapshot.accountsUnblocked ?? 0,
    customerNames: snapshot.customerNames ?? [],
    topFeature: snapshot.topFeature
      ? { summary: snapshot.topFeature.summary, customers: snapshot.topFeature.customers }
      : null,
    builders: (snapshot.builders ?? []).map((b) => ({
      name: b.displayName ?? 'Teammate',
      count: b.featuresShipped,
    })),
    quote: snapshot.quote
      ? { text: snapshot.quote.text, customer: snapshot.quote.customerName, kind: snapshot.quote.kind === 'reply' ? 'reply' : 'request' }
      : null,
    metrics: { avgDaysToClose: snapshot.avgDaysToClose ?? null },
  };
}
