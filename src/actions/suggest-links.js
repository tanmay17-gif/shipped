import { createJiraClient, adfToText } from '../lib/jira.js';
import { createJsmClient } from '../lib/jsm.js';
import { createLedger } from '../lib/ledger.js';
import { candidateFeatures, withSuggestions } from '../lib/match.js';

/**
 * Rovo action: unlinked requests that look like an existing feature, with the reason (shared terms) and a
 * confidence. Scout shows them and only calls `link-requests` after the founder confirmed.
 */
export async function run(_payload, _context, deps = {}) {
  const ledger = deps.ledger ?? createLedger();
  const jira = deps.jira ?? createJiraClient();
  const jsm = deps.jsm ?? createJsmClient(jira);
  const now = deps.now ?? (() => new Date());
  const { devProjectKey, jsmProjectKey } = await ledger.getSettings();

  const [inbox, issues] = await Promise.all([
    jsm.listUnlinkedRequests(jsmProjectKey),
    jira.searchIssues(`project = "${devProjectKey}" AND (statusCategory != Done OR resolved >= -30d) ORDER BY created DESC`, ['summary', 'description', 'status', 'resolutiondate']),
  ]);
  const dismissed = await ledger.getDismissedMap(inbox.map((request) => request.key));
  const features = candidateFeatures(
    issues.map((issue) => ({ ...issue, fields: { ...issue.fields, description: adfToText(issue.fields?.description) } })),
    now(),
  );
  const suggestions = withSuggestions(inbox, features, dismissed)
    .filter((request) => request.suggestion)
    .map(({ key, summary, reporter, suggestion }) => ({
      requestKey: key,
      summary,
      customer: reporter,
      featureKey: suggestion.featureKey,
      featureSummary: suggestion.featureSummary,
      confidence: suggestion.confidence,
      matchedTerms: suggestion.matchedTerms,
    }))
    .sort((a, b) => (a.confidence === b.confidence ? 0 : a.confidence === 'high' ? -1 : 1) || (a.featureKey < b.featureKey ? -1 : a.featureKey > b.featureKey ? 1 : 0));
  return { project: jsmProjectKey, count: suggestions.length, suggestions };
}
