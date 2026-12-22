import { createJiraClient } from '../lib/jira.js';
import { createJsmClient } from '../lib/jsm.js';
import { createLedger } from '../lib/ledger.js';

/** Rovo action: open JSM requests that no dev issue is linked to yet. */
export async function run(_payload, _context, deps = {}) {
  const ledger = deps.ledger ?? createLedger();
  const jsm = deps.jsm ?? createJsmClient(createJiraClient());
  const { jsmProjectKey } = await ledger.getSettings();
  const requests = await jsm.listUnlinkedRequests(jsmProjectKey);
  return { project: jsmProjectKey, count: requests.length, requests };
}
