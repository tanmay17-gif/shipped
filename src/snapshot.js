import { createJiraClient } from './lib/jira.js';
import { createLedger } from './lib/ledger.js';
import { mapSettled } from './lib/async.js';
import { aggregateWrapped, monthLabel, monthOf, preferReplyQuote } from './lib/wrapped.js';

const PROFILE_LOOKUPS = 5;

const defaultDeps = () => ({ ledger: createLedger(), jira: createJiraClient(), now: () => new Date() });

/** Looks up names and avatars for the ranked builders; an unreachable profile degrades to a generic name. */
async function withProfiles(builders, jira) {
  const lookups = await mapSettled(builders, PROFILE_LOOKUPS, (builder) => jira.getUser(builder.accountId));
  return lookups.map(({ item, value }) => ({
    ...item,
    displayName: value?.displayName ?? 'A teammate',
    avatarUrl: value?.avatarUrls?.['48x48'] ?? null,
  }));
}

/** Builds the Wrapped data for one month from the ship ledger. Does not store it. */
export async function buildSnapshot(month, deps = defaultDeps()) {
  const { ledger, jira, now } = deps;
  const [events, settings, reactions] = await Promise.all([
    ledger.listShipEventsByMonth(month),
    ledger.getSettings(),
    ledger.listReactions(month),
  ]);
  const recap = aggregateWrapped(events, month);
  return {
    ...recap,
    quote: preferReplyQuote(recap.quote, reactions),
    builders: await withProfiles(recap.builders, jira),
    monthLabel: monthLabel(month),
    companyName: settings.companyName,
    generatedAt: now().toISOString(),
  };
}

/** Rebuilds and stores the current month's snapshot so the public share page needs no Jira calls. */
export async function refreshSnapshot(deps = defaultDeps()) {
  const snapshot = await buildSnapshot(monthOf(deps.now()), deps);
  await deps.ledger.saveSnapshot(snapshot);
  return snapshot;
}

/** Scheduled trigger entry point (daily). */
export async function run() {
  const snapshot = await refreshSnapshot();
  console.log(`Wrapped snapshot ${snapshot.month}: ${snapshot.featuresShipped} features, ${snapshot.customersReached} customers`);
}
