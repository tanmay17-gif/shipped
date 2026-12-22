import { createJiraClient } from '../lib/jira.js';
import { createLedger } from '../lib/ledger.js';

/** Rovo action: open issues in the dev project, so Scout can match customer themes to existing work. */
export async function run(_payload, _context, deps = {}) {
  const ledger = deps.ledger ?? createLedger();
  const jira = deps.jira ?? createJiraClient();
  const { devProjectKey } = await ledger.getSettings();
  const jql = `project = "${devProjectKey}" AND statusCategory != Done ORDER BY created DESC`;
  const issues = await jira.searchIssues(jql, ['summary', 'status']);
  return {
    project: devProjectKey,
    issues: issues.map((issue) => ({ key: issue.key, summary: issue.fields.summary, status: issue.fields.status?.name ?? null })),
  };
}
