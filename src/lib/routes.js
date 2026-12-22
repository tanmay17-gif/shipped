import { distinctAccountNames, groupAccounts } from './accounts.js';
import { releasePageTitle } from './confluence.js';
import { monthLabel } from './wrapped.js';

const MAX_STORED_ACCOUNTS = 50;

/** Plain text ready to paste in Slack or a CRM. */
export function buildSalesNote({ summary, issueKey, accounts, individuals }) {
  const head = `${summary} is live (${issueKey}).`;
  const people = `${individuals} individual ${individuals === 1 ? 'customer' : 'customers'}`;
  if (accounts.length === 0) return individuals > 0 ? `${head} Asked by ${people}.` : head;
  const list = accounts.map((account) => `${account.name} (${account.requests})`).join(', ');
  return `${head} Accounts that asked: ${list}.${individuals > 0 ? ` Plus ${people}.` : ''}`;
}

export function buildSalesRoute({ summary, issueKey, requests }) {
  const { accounts, individuals } = groupAccounts(requests);
  return { accounts, individuals, note: buildSalesNote({ summary, issueKey, accounts, individuals }) };
}

export const buildFinanceRoute = (month) => ({ month, monthLabel: monthLabel(month) });

export const buildSupportRoute = ({ customersNotified, failed }) => ({ customersNotified, failed });

/** Account names stored on the ship event for Wrapped (capped to stay far below the storage limit). */
export const accountNamesForEvent = (requests) => distinctAccountNames(requests).slice(0, MAX_STORED_ACCOUNTS);

export const skippedMarketing = (reason, month) => ({ status: 'skipped', pageTitle: releasePageTitle(month), url: null, reason });

/**
 * Runs the Marketing route; never throws. `publish` is `(section request) => { status, pageTitle, url }`.
 */
export async function runMarketingRoute({ spaceKey, month, publish, section }) {
  if (!spaceKey) return skippedMarketing('No Confluence space set', month);
  try {
    const out = await publish({ spaceKey, title: releasePageTitle(month), section });
    return { status: out.status, pageTitle: out.pageTitle, url: out.url ?? null };
  } catch (error) {
    const reason = String(error instanceof Error ? error.message : error).slice(0, 200);
    return { status: 'failed', pageTitle: releasePageTitle(month), url: null, reason };
  }
}
