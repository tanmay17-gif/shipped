import { createLedger } from '../src/lib/ledger.js';

/** In-memory stand-in for the Forge KVS: plain keys plus the `ship-event` entity with partition queries. */
export function createFakeStore() {
  const data = new Map();
  const entities = new Map();

  const entity = (name) => {
    const rows = entities.get(name) ?? new Map();
    entities.set(name, rows);
    return {
      set: async (key, value) => void rows.set(key, value),
      query: () => ({
        index: (_name, { partition: [value] }) => ({
          limit: () => ({
            getMany: async () => ({
              results: [...rows.values()].filter((row) => Object.values(row).includes(value)).map((row) => ({ value: row })),
            }),
          }),
        }),
      }),
    };
  };

  return {
    get: async (key) => data.get(key),
    set: async (key, value, options) => {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(key)) throw new Error('KEY_ALREADY_EXISTS');
      data.set(key, value);
    },
    delete: async (key) => void data.delete(key),
    entity,
    data,
  };
}

const request = (key, summary) => ({ key, summary, fields: { summary } });

/** A dev issue linked to `requestKeys` of the HELP project (plus one unrelated LOOP link). */
export const issueWithLinks = (requestKeys, extra = {}) => ({
  key: 'LOOP-7',
  fields: {
    summary: 'CSV export',
    status: { id: '3', name: 'Done', statusCategory: { key: 'done' } },
    assignee: { accountId: 'acc-1', displayName: 'Ada Lovelace' },
    issuelinks: [
      ...requestKeys.map((key) => ({ type: { name: 'Relates' }, inwardIssue: request(key, `Please add ${key}`) })),
      { type: { name: 'Blocks' }, outwardIssue: request('LOOP-9', 'Other dev work') },
    ],
    ...extra,
  },
});

/**
 * Fake collaborators for runBroadcast. `failOn` makes public comments to those request keys reject;
 * `calls` records everything that was sent.
 */
export function createBroadcastDeps({ requestKeys = ['HELP-1', 'HELP-2'], failOn = [], failThanks = false, orgs = {}, confluence, optedOut = [], infos = {}, autoSend = false, status } = {}) {
  const store = createFakeStore();
  // A configured app (both project keys saved), as after the first setup.
  store.data.set('settings', { devProjectKey: 'LOOP', jsmProjectKey: 'HELP', autoSend });
  const calls = { publicComments: [], devComments: [], published: [] };
  const jira = {
    getIssue: async () => issueWithLinks(requestKeys, status ? { status } : {}),
    getOrganizationFieldId: async () => 'customfield_10002',
    addComment: async (issueKey, body) => {
      if (failThanks) throw new Error('403 forbidden');
      calls.devComments.push({ issueKey, body });
    },
  };
  const jsm = {
    getRequestInfo: async (key) => ({ customerName: `Customer ${key}`, requestedAt: '2026-11-04T09:30:00.000Z', organization: orgs[key] ?? null, optedOut: optedOut.includes(key), ...(infos[key] ?? {}) }),
    addPublicComment: async (key, text) => {
      if (failOn.includes(key)) throw new Error('JSM said 500');
      calls.publicComments.push({ key, text });
    },
  };
  const fakeConfluence = confluence ?? {
    listSpaces: async () => [],
    publishSection: async (args) => {
      calls.published.push(args);
      return { status: 'drafted', pageTitle: args.title, url: 'https://x.atlassian.net/wiki/spaces/MKT/pages/1' };
    },
  };
  return { ledger: createLedger(store), jira, jsm, confluence: fakeConfluence, now: () => new Date('2026-12-10T10:00:00Z'), calls, store };
}
