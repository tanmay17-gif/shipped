import { kvs } from '@forge/kvs';
import { DEFAULT_MESSAGE_TEMPLATE, DEFAULT_THANK_TEMPLATE, LEGACY_DEFAULT_MESSAGE_TEMPLATE } from './message.js';
import { generateToken } from './security.js';

export const SHIP_EVENT_ENTITY = 'ship-event';

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,9}$/;
const TEMPLATE_LIMIT = 1000;
const PAGE_SIZE = 100;
export const REACTIONS_LIMIT = 50;

// Project keys start empty: until both are saved the app is "not configured" and shows demo data.
export const DEFAULT_SETTINGS = Object.freeze({
  devProjectKey: '',
  jsmProjectKey: '',
  messageTemplate: DEFAULT_MESSAGE_TEMPLATE,
  thankTemplate: DEFAULT_THANK_TEMPLATE,
  useLlm: false,
  companyName: '',
  demoMode: false,
  autoSend: false,
  confluenceSpaceKey: '',
});

/** A Confluence space key: uppercase letters and digits only (anything else is dropped); empty disables the Marketing route. */
export const sanitizeSpaceKey = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 50);

/** Validates a settings patch from the UI and returns only the fields that may be stored. */
export function sanitizeSettingsPatch(patch) {
  const clean = {};
  for (const field of ['devProjectKey', 'jsmProjectKey']) {
    if (patch[field] === undefined) continue;
    const value = String(patch[field]).trim().toUpperCase();
    if (!PROJECT_KEY.test(value)) throw new Error(`${field} must be a Jira project key such as LOOP.`);
    clean[field] = value;
  }
  for (const field of ['messageTemplate', 'thankTemplate']) {
    if (patch[field] === undefined) continue;
    const value = String(patch[field]).trim();
    if (!value || value.length > TEMPLATE_LIMIT) throw new Error(`${field} must be 1 to ${TEMPLATE_LIMIT} characters.`);
    clean[field] = value;
  }
  if (patch.companyName !== undefined) clean.companyName = String(patch.companyName).trim().slice(0, 80);
  if (patch.confluenceSpaceKey !== undefined) clean.confluenceSpaceKey = sanitizeSpaceKey(patch.confluenceSpaceKey);
  if (patch.useLlm !== undefined) clean.useLlm = patch.useLlm === true;
  if (patch.demoMode !== undefined) clean.demoMode = patch.demoMode === true;
  if (patch.autoSend !== undefined) clean.autoSend = patch.autoSend === true;
  return clean;
}

const eventKey = (event) => `${event.issueKey}:${Date.parse(event.shippedAt)}`;

/** Storage operations behind one seam: pass a fake store in tests, the Forge KVS in production. */
export function createLedger(store = kvs) {
  const events = () => store.entity(SHIP_EVENT_ENTITY);

  async function collectAll(buildQuery) {
    const items = [];
    let cursor;
    do {
      const query = buildQuery().limit(PAGE_SIZE);
      const page = await (cursor ? query.cursor(cursor) : query).getMany();
      items.push(...page.results.map((result) => result.value));
      cursor = page.nextCursor;
    } while (cursor);
    return items;
  }

  const ledger = {
    async getSettings() {
      const settings = { ...DEFAULT_SETTINGS, ...((await store.get('settings')) ?? {}) };
      // Installs that still carry the previous default template get the new smarter one.
      if (settings.messageTemplate === LEGACY_DEFAULT_MESSAGE_TEMPLATE) settings.messageTemplate = DEFAULT_MESSAGE_TEMPLATE;
      return settings;
    },

    async saveSettings(patch) {
      const next = { ...(await ledger.getSettings()), ...sanitizeSettingsPatch(patch) };
      await store.set('settings', next);
      return next;
    },

    /** The stored share token, or undefined if none was ever issued. Never creates one. */
    readShareToken: () => store.get('share-token'),

    /** The secret behind the investor link. Created on first use. */
    async getShareToken() {
      return (await ledger.readShareToken()) ?? ledger.rotateShareToken();
    },

    /** Replacing the token invalidates every link handed out before. */
    async rotateShareToken() {
      const token = generateToken();
      await store.set('share-token', token);
      return token;
    },

    /**
     * Claims the idempotency lock for an issue. Atomic: of two concurrent callers
     * (trigger and button) only one gets `true`. `force` takes the lock over for a deliberate resend.
     */
    async claimShipLock(issueKey, { force = false } = {}) {
      const key = `shipped:${issueKey}`;
      const lock = { claimedAt: new Date().toISOString() };
      if (force) {
        await store.set(key, lock);
        return true;
      }
      try {
        await store.set(key, lock, { keyPolicy: 'FAIL_IF_EXISTS' });
        return true;
      } catch (error) {
        if ((await store.get(key)) !== undefined) return false;
        throw error;
      }
    },

    /**
     * Claims the right to notify one request of one issue, exactly once, ever. Atomic like the ship lock:
     * of two concurrent callers only one gets `true`. Released only when the comment could not be posted.
     */
    async claimNotify(issueKey, requestKey) {
      const key = `notified:${issueKey}:${requestKey}`;
      try {
        await store.set(key, { claimedAt: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS' });
        return true;
      } catch (error) {
        if ((await store.get(key)) !== undefined) return false;
        throw error;
      }
    },

    releaseNotify: (issueKey, requestKey) => store.delete(`notified:${issueKey}:${requestKey}`),

    /** Feature keys already dismissed for a request (never suggested again). */
    async getDismissed(requestKey) {
      return (await store.get(`dismissed:${requestKey}`)) ?? [];
    },

    /** `{ requestKey: [featureKey] }` for the given requests; requests without dismissals are left out. */
    async getDismissedMap(requestKeys) {
      const entries = await Promise.all(requestKeys.map(async (key) => [key, await ledger.getDismissed(key)]));
      return Object.fromEntries(entries.filter(([, list]) => list.length > 0));
    },

    async dismissSuggestion(requestKey, featureKey) {
      const current = await ledger.getDismissed(requestKey);
      if (!current.includes(featureKey)) await store.set(`dismissed:${requestKey}`, [...current, featureKey]);
    },

    isShipLocked: async (issueKey) => (await store.get(`shipped:${issueKey}`)) !== undefined,

    releaseShipLock: (issueKey) => store.delete(`shipped:${issueKey}`),

    saveShipEvent: (event) => events().set(eventKey(event), event),

    listShipEventsByMonth: (month) =>
      collectAll(() => events().query().index('by-month', { partition: [month] })),

    listShipEventsByIssue: (issueKey) =>
      collectAll(() => events().query().index('by-issue', { partition: [issueKey] })),

    /** Customer replies of one month, newest first. */
    async listReactions(month) {
      return (await store.get(`reactions:${month}`)) ?? [];
    },

    /** Stores a reply under its month (newest first, capped). Returns false for a duplicate. */
    async addReaction(reaction) {
      const key = `reactions:${reaction.at.slice(0, 7)}`;
      const current = (await store.get(key)) ?? [];
      const same = (other) => other.requestKey === reaction.requestKey && other.at === reaction.at && other.text === reaction.text;
      if (current.some(same)) return false;
      await store.set(key, [reaction, ...current].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, REACTIONS_LIMIT));
      return true;
    },

    getSnapshot: (month) => store.get(`wrapped:${month}`),

    saveSnapshot: (snapshot) => store.set(`wrapped:${snapshot.month}`, snapshot),
  };
  return ledger;
}
