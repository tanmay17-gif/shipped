import { linkedRequests } from './jira.js';

/**
 * Ranks open dev issues by how many customer requests are linked to them.
 * Deterministic counting (real issue links), so the board never depends on AI grouping.
 * Issues nobody asked for are left out.
 */
export function rankDemand(issues, jsmProjectKey) {
  return issues
    .map((issue) => {
      const requests = linkedRequests(issue, jsmProjectKey);
      return {
        issueKey: issue.key,
        summary: issue.fields.summary,
        status: issue.fields.status?.name ?? null,
        statusCategory: issue.fields.status?.statusCategory?.key ?? null,
        customerCount: requests.length,
        requestKeys: requests.map((request) => request.key),
      };
    })
    .filter((feature) => feature.customerCount > 0)
    .sort((a, b) => b.customerCount - a.customerCount || (a.issueKey < b.issueKey ? -1 : 1));
}
