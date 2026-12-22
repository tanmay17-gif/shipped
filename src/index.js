import { webTrigger } from '@forge/api';
import Resolver from '@forge/resolver';
import { createLedger } from './lib/ledger.js';
import { toSettings } from './lib/view-models.js';
import { demandBoard, dismissSuggestion, getSetup, issueDemand, linkAllSuggested, linkRequest, preview, requireIssueKey, ship, wrapped } from './service.js';

const resolver = new Resolver();

// Setup and settings ----------------------------------------------------------
resolver.define('getSetup', () => getSetup());
resolver.define('getSettings', async () => toSettings(await createLedger().getSettings()));
resolver.define('saveSettings', async ({ payload }) =>
  toSettings(await createLedger().saveSettings(payload?.settings ?? payload ?? {})),
);

// Issue panel -----------------------------------------------------------------
resolver.define('getIssueDemand', ({ payload }) => issueDemand(requireIssueKey(payload)));
resolver.define('previewMessage', ({ payload }) => preview(requireIssueKey(payload)));
resolver.define('shipNow', ({ payload }) =>
  ship({ issueKey: requireIssueKey(payload), force: payload.force === true, exclude: Array.isArray(payload.exclude) ? payload.exclude.map(String) : [] }),
);

// Demand board and Startup Wrapped --------------------------------------------
resolver.define('getDemandBoard', () => demandBoard());
// Scout matchmaking: the founder confirms, then these link (or dismiss) -----------
resolver.define('linkRequest', ({ payload }) => linkRequest({ requestKey: payload?.requestKey, featureKey: payload?.featureKey }));
resolver.define('linkAllSuggested', ({ payload }) => linkAllSuggested({ pairs: payload?.pairs }));
resolver.define('dismissSuggestion', ({ payload }) => dismissSuggestion({ requestKey: payload?.requestKey, featureKey: payload?.featureKey }));

resolver.define('getWrapped', ({ payload }) => wrapped(payload?.month));

// Sharing ---------------------------------------------------------------------
/** The investor link: the share web trigger URL plus the secret token. */
async function buildShareLink(ledger) {
  const url = new URL(await webTrigger.getUrl('share'));
  url.searchParams.set('token', await ledger.getShareToken());
  return url.toString();
}

resolver.define('getShareLink', async () => ({ url: await buildShareLink(createLedger()) }));

resolver.define('rotateShareToken', async () => {
  const ledger = createLedger();
  await ledger.rotateShareToken();
  return { url: await buildShareLink(ledger) };
});

export const handler = resolver.getDefinitions();
