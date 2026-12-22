import { createJiraClient } from '../lib/jira.js';
import { createLedger } from '../lib/ledger.js';
import { linkRequests } from './link-requests.js';

/** Rovo action: creates a dev issue for a new customer theme, then links the requests that asked for it. */
export async function run(payload, _context, deps = {}) {
  const ledger = deps.ledger ?? createLedger();
  const jira = deps.jira ?? createJiraClient();
  const settings = await ledger.getSettings();

  const issueKey = await jira.createIssue({
    projectKey: settings.devProjectKey,
    summary: payload.summary,
    description: payload.description ?? payload.summary,
  });
  const links = await linkRequests({ issueKey, requestKeys: payload.requestKeys }, { jira, settings });
  return { created: issueKey, ...links };
}
