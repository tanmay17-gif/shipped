import { defaultDeps, runBroadcast } from './broadcast.js';
import { isDoneTransition, projectKeyOf } from './lib/jira.js';

/**
 * Handler for `avi:jira:updated:issue`. Ignores everything except a status change
 * into the Done category on an issue of the configured dev project. Only sends when `autoSend` is on;
 * opted-out customers are never sent to (see runBroadcast).
 */
export async function run(event, _context, deps = defaultDeps()) {
  const issueKey = event.issue?.key;
  if (!issueKey) return { status: 'ignored', reason: 'no-issue' };

  const settings = await deps.ledger.getSettings();
  if (projectKeyOf(issueKey) !== settings.devProjectKey) return { status: 'ignored', reason: 'other-project' };
  if (!(await isDoneTransition(event, (statusId) => deps.jira.getStatusCategoryKey(statusId)))) {
    return { status: 'ignored', reason: 'not-done-transition' };
  }

  // Auto-send is opt-in: otherwise the issue panel shows "Ready to ship" and waits for the founder.
  if (settings.autoSend !== true) return { status: 'ready', reason: 'auto-send-off' };

  const result = await runBroadcast({ issueKey }, deps);
  console.log(`Shipped ${issueKey}: ${result.status}${result.reason ? ` (${result.reason})` : ''}`);
  return result;
}
