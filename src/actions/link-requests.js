import { mapSettled } from '../lib/async.js';
import { createJiraClient } from '../lib/jira.js';
import { createLedger } from '../lib/ledger.js';
import { parseRequestKeys } from './request-keys.js';

/**
 * Links customer requests to a dev issue with standard Jira issue links.
 * Scout only calls this after the founder confirmed the proposal.
 */
export async function linkRequests({ issueKey, requestKeys }, { jira, settings }) {
  const keys = parseRequestKeys(requestKeys, settings.jsmProjectKey);
  const outcomes = await mapSettled(keys, 3, (requestKey) => jira.linkIssues(issueKey, requestKey));
  return {
    issueKey,
    linked: outcomes.filter((outcome) => !outcome.error).map((outcome) => outcome.item),
    failed: outcomes.filter((outcome) => outcome.error).map(({ item, error }) => ({ requestKey: item, error: error.message })),
  };
}

export async function run(payload, _context, deps = {}) {
  const ledger = deps.ledger ?? createLedger();
  const jira = deps.jira ?? createJiraClient();
  return linkRequests({ issueKey: payload.issueKey, requestKeys: payload.requestKeys }, { jira, settings: await ledger.getSettings() });
}
