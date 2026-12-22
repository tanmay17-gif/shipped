// Resolver logic with injectable deps; index.js only wires these to the Forge resolver.
import { defaultDeps, getIssueDemand, previewBroadcast, runBroadcast } from './broadcast.js';
import { demoBoard, demoIssueDemand, demoShip, demoSnapshot, DEMO_COMPANY } from './lib/demo-data.js';
import { adfToText } from './lib/jira.js';
import { candidateFeatures, withSuggestions } from './lib/match.js';
import { distinctAccountNames } from './lib/accounts.js';
import { computeBoardMetrics } from './lib/metrics.js';
import { rankDemand } from './lib/demand.js';
import { customerFacts, renderShipMessage } from './lib/message.js';
import { toBoard, toIssueDemand, toPreview, toSetup, toShipResult, toWrapped } from './lib/view-models.js';
import { isMonth, monthOf } from './lib/wrapped.js';
import { buildSnapshot } from './snapshot.js';
import { linkRequests } from './actions/link-requests.js';

const ISSUE_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

export const requireIssueKey = (payload) => {
  if (!ISSUE_PATTERN.test(payload?.issueKey ?? '')) throw new Error('A valid issueKey is required.');
  return payload.issueKey;
};

const REQUEST_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;
export const MAX_LINK_PAIRS = 25;

/**
 * Demo or real? Demo mode is a choice; an unconfigured app (project keys missing) also shows demo data,
 * flagged `setupNeeded` so the UI can invite the user to connect their projects.
 */
export function modeOf(settings) {
  if (settings.demoMode) return { demo: true, setupNeeded: false };
  const configured = Boolean(settings.devProjectKey && settings.jsmProjectKey);
  return { demo: !configured, setupNeeded: !configured };
}

const tag = (response, { setupNeeded }) => ({ ...response, setupNeeded });

/** Jira issue with its description flattened to text, as the matcher expects. */
const withTextDescription = (issue) => ({ ...issue, fields: { ...issue.fields, description: adfToText(issue.fields?.description) } });

export async function getSetup(deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  let projects = [];
  try {
    projects = await deps.jira.listProjects();
  } catch (error) {
    console.warn(`Could not list projects: ${error.message}`);
  }
  let spaces = [];
  try {
    spaces = (await deps.confluence?.listSpaces()) ?? [];
  } catch (error) {
    console.warn(`Could not list Confluence spaces: ${error.message}`);
  }
  return toSetup(settings, projects, spaces);
}

export async function issueDemand(issueKey, deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  if (mode.demo) return tag(toIssueDemand(demoIssueDemand(issueKey, deps.now()), true), mode);
  return tag(toIssueDemand(await getIssueDemand(issueKey, deps), false), mode);
}

export async function preview(issueKey, deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  if (!mode.demo) return tag(toPreview(await previewBroadcast(issueKey, deps), false), mode);
  const demand = demoIssueDemand(issueKey, deps.now());
  const [first] = demand.customers;
  const facts = customerFacts(
    demand.customers.map((c) => ({ key: c.key, customerName: c.customerName, requestedAt: c.requestedAt, summary: c.summary })),
    deps.now(),
  );
  const message = renderShipMessage({
    settings: { ...settings, companyName: settings.companyName || DEMO_COMPANY },
    customerName: first.customerName,
    featureSummary: demand.summary,
    ...facts.get(first.key),
  });
  return tag(toPreview({ message, customerName: first.customerName }, true), mode);
}

export async function ship({ issueKey, force = false, exclude = [] }, deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  if (mode.demo) return tag(toShipResult(demoShip(issueKey, deps.now(), exclude), true), mode);
  return tag(toShipResult(await runBroadcast({ issueKey, force, exclude }, deps), false), mode);
}

export async function demandBoard(deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  if (mode.demo) {
    const { ranked, unlinked, metrics } = demoBoard(deps.now());
    return tag(toBoard(ranked, unlinked, metrics, true), mode);
  }
  const { devProjectKey, jsmProjectKey } = settings;
  const orgFieldId = (await deps.jira.getOrganizationFieldId?.().catch(() => null)) ?? null;
  const [issues, inbox, infos] = await Promise.all([
    deps.jira.searchIssues(`project = "${devProjectKey}" AND (statusCategory != Done OR resolved >= -90d) ORDER BY created DESC`, ['summary', 'description', 'status', 'issuelinks', 'resolutiondate']),
    deps.jsm.listUnlinkedRequests(jsmProjectKey),
    deps.jsm.listRequestInfo(jsmProjectKey, orgFieldId),
  ]);
  const ranked = rankDemand(issues, jsmProjectKey).map((feature) => ({
    ...feature,
    accountCount: distinctAccountNames(feature.requestKeys.map((key) => ({ organization: infos.get(key)?.organization }))).length,
  }));
  const features = await Promise.all(
    ranked.map(async (feature) => {
      const shipped = feature.statusCategory === 'done';
      const events = shipped ? await deps.ledger.listShipEventsByIssue(feature.issueKey) : [];
      return {
        shipped,
        notifiedKeys: events.filter((e) => e.status !== 'failed').flatMap((e) => e.requestKeys ?? []),
        requests: feature.requestKeys.map((key) => ({
          key,
          customer: infos.get(key)?.customerName ?? key,
          createdAt: infos.get(key)?.createdAt,
        })),
      };
    }),
  );
  const dismissed = await deps.ledger.getDismissedMap(inbox.map((request) => request.key));
  const unlinked = withSuggestions(inbox, candidateFeatures(issues.map(withTextDescription), deps.now()), dismissed);
  return tag(toBoard(ranked, unlinked, computeBoardMetrics(features, deps.now()), false), mode);
}

export async function wrapped(month, deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  const chosen = isMonth(month) ? month : monthOf(deps.now());
  if (mode.demo) return tag(toWrapped(demoSnapshot(chosen, deps.now()), true), mode);
  return tag(toWrapped(await buildSnapshot(chosen, deps), false), mode);
}

// Scout matchmaking ----------------------------------------------------------------

const validKey = (key) => REQUEST_PATTERN.test(String(key ?? ''));

/** Links one request to the feature the founder confirmed ("Relates" link, same helper as the Rovo action). */
export async function linkRequest({ requestKey, featureKey }, deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  if (!validKey(requestKey) || !validKey(featureKey)) return tag({ demo: mode.demo, ok: false, error: 'A valid requestKey and featureKey are required.' }, mode);
  if (mode.demo) return tag({ demo: true, ok: true }, mode);
  try {
    const { failed } = await linkRequests({ issueKey: featureKey, requestKeys: [requestKey] }, { jira: deps.jira, settings });
    return tag(failed.length ? { demo: false, ok: false, error: failed[0].error } : { demo: false, ok: true }, mode);
  } catch (error) {
    return tag({ demo: false, ok: false, error: error.message }, mode);
  }
}

/** Links up to 25 confirmed (request, feature) pairs. Per-request failures are reported, never thrown. */
export async function linkAllSuggested({ pairs }, deps = defaultDeps()) {
  const settings = await deps.ledger.getSettings();
  const mode = modeOf(settings);
  const list = Array.isArray(pairs) ? pairs : [];
  const accepted = list.slice(0, MAX_LINK_PAIRS);
  const failed = list.slice(MAX_LINK_PAIRS).map((pair) => ({ requestKey: String(pair?.requestKey ?? ''), error: `Only ${MAX_LINK_PAIRS} links at a time.` }));
  const usable = accepted.filter((pair) => {
    const ok = validKey(pair?.requestKey) && validKey(pair?.featureKey);
    if (!ok) failed.push({ requestKey: String(pair?.requestKey ?? ''), error: 'Invalid request or feature key.' });
    return ok;
  });
  if (mode.demo) return tag({ demo: true, linked: usable.length, failed }, mode);
  const byFeature = Map.groupBy(usable, (pair) => pair.featureKey);
  let linked = 0;
  for (const [featureKey, group] of byFeature) {
    try {
      const result = await linkRequests({ issueKey: featureKey, requestKeys: group.map((pair) => pair.requestKey) }, { jira: deps.jira, settings });
      linked += result.linked.length;
      failed.push(...result.failed);
    } catch (error) {
      failed.push(...group.map((pair) => ({ requestKey: pair.requestKey, error: error.message })));
    }
  }
  return tag({ demo: false, linked, failed }, mode);
}

/** Remembers "not this one" so the pair is never suggested again. Demo mode stores nothing. */
export async function dismissSuggestion({ requestKey, featureKey }, deps = defaultDeps()) {
  const mode = modeOf(await deps.ledger.getSettings());
  if (!validKey(requestKey) || !validKey(featureKey)) return tag({ demo: mode.demo, ok: false }, mode);
  if (mode.demo) return tag({ demo: true, ok: true }, mode);
  await deps.ledger.dismissSuggestion(requestKey, featureKey);
  return tag({ demo: false, ok: true }, mode);
}
