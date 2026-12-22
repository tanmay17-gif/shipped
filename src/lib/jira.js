import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { findOrganizationFieldId } from './accounts.js';
import { jsonRequest, readJson, requestAsApp } from './http.js';

const SEARCH_PAGE_SIZE = 100;
const SEARCH_MAX_PAGES = 5;
const PROJECT_PAGE_SIZE = 50;
const PROJECT_MAX_PAGES = 20;

// ---------------------------------------------------------------- pure helpers

export const projectKeyOf = (issueKey) => issueKey.slice(0, issueKey.lastIndexOf('-'));

/** Flattens an Atlassian Document Format node to plain text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  const inner = (node.content ?? []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  return inner.trim();
}

export const textToAdf = (value) => ({
  version: 1,
  type: 'doc',
  content: String(value)
    .split(/\n{2,}/)
    .map((block) => ({ type: 'paragraph', content: [{ type: 'text', text: block }] })),
});

/**
 * Keeps the issues linked to `issue` that belong to the JSM project, whatever the link
 * type or direction. Duplicate links to the same request collapse into one entry.
 */
export function linkedRequests(issue, jsmProjectKey) {
  const links = issue?.fields?.issuelinks ?? [];
  const found = new Map();
  for (const link of links) {
    const other = link.inwardIssue ?? link.outwardIssue;
    if (!other?.key || projectKeyOf(other.key) !== jsmProjectKey || found.has(other.key)) continue;
    found.set(other.key, {
      key: other.key,
      summary: other.fields?.summary ?? other.key,
      status: other.fields?.status?.name ?? null,
    });
  }
  return [...found.values()];
}

/** The status field change in an `avi:jira:updated:issue` changelog, if there is one. */
export const statusChange = (changelog) => (changelog?.items ?? []).find((item) => item.fieldId === 'status' || item.field === 'status');

/**
 * True when the event moved the issue into the Done status category.
 * Uses the category key (not the status name) so renamed workflows keep working;
 * `fetchCategoryKey(statusId)` is only called when the payload lacks the category.
 */
export async function isDoneTransition(event, fetchCategoryKey) {
  const change = statusChange(event?.changelog);
  if (!change) return false;
  const status = event.issue?.fields?.status;
  const inlineKey = status && String(status.id) === String(change.to) ? status.statusCategory?.key : undefined;
  return (inlineKey ?? (await fetchCategoryKey(change.to))) === 'done';
}

/** Prefers Story, then Task, then any non-subtask type. */
export function pickIssueType(issueTypes) {
  const usable = issueTypes.filter((type) => !type.subtask);
  const byName = (name) => usable.find((type) => type.name.toLowerCase() === name);
  return byName('story') ?? byName('task') ?? usable[0];
}

// ---------------------------------------------------------------- API client

/** Jira REST calls the app needs. `request` is injectable so tests never touch the network. */
export const ORG_FIELD_KEY = 'org-field-id';

export function createJiraClient(request = requestAsApp, store = kvs) {
  const getJson = async (target, label) => readJson(await request(target, { headers: { Accept: 'application/json' } }), label);

  return {
    getIssue: (key, fields) =>
      getJson(route`/rest/api/3/issue/${key}?fields=${fields.join(',')}`, `Read issue ${key}`),

    async getStatusCategoryKey(statusId) {
      const status = await getJson(route`/rest/api/3/status/${String(statusId)}`, `Read status ${statusId}`);
      return status.statusCategory?.key;
    },

    /** The JSM Organizations field id (cached in KVS; looked up again when the cache is empty). Null when the site has none. */
    async getOrganizationFieldId() {
      const cached = await store.get(ORG_FIELD_KEY);
      if (cached) return cached;
      const id = findOrganizationFieldId(await getJson(route`/rest/api/3/field`, 'List fields'));
      if (id) await store.set(ORG_FIELD_KEY, id);
      return id;
    },

    getUser: (accountId) => getJson(route`/rest/api/3/user?accountId=${accountId}`, 'Read user'),

    async addComment(issueKey, adfBody) {
      const response = await request(route`/rest/api/3/issue/${issueKey}/comment`, jsonRequest('POST', { body: adfBody }));
      await readJson(response, `Comment on ${issueKey}`);
    },

    /** Paged JQL search (the enhanced `search/jql` endpoint). */
    async searchIssues(jql, fields) {
      const issues = [];
      let nextPageToken;
      for (let page = 0; page < SEARCH_MAX_PAGES; page += 1) {
        const query = new URLSearchParams({ jql, fields: fields.join(','), maxResults: String(SEARCH_PAGE_SIZE) });
        if (nextPageToken) query.set('nextPageToken', nextPageToken);
        const result = await getJson(route`/rest/api/3/search/jql?${query}`, 'Search issues');
        issues.push(...result.issues);
        nextPageToken = result.nextPageToken;
        if (!nextPageToken) break;
      }
      return issues;
    },

    /** Every project the app can see, paged 50 at a time: key, name and Jira's projectTypeKey. */
    async listProjects() {
      const projects = [];
      for (let page = 0, startAt = 0; page < PROJECT_MAX_PAGES; page += 1) {
        const result = await getJson(route`/rest/api/3/project/search?startAt=${startAt}&maxResults=${PROJECT_PAGE_SIZE}`, 'List projects');
        const values = result.values ?? [];
        projects.push(...values.map(({ key, name, projectTypeKey }) => ({ key, name, projectTypeKey })));
        startAt += values.length;
        if (result.isLast !== false || values.length === 0) break;
      }
      return projects;
    },

    async linkIssues(issueKey, requestKey) {
      const types = (await getJson(route`/rest/api/3/issueLinkType`, 'Read link types')).issueLinkTypes;
      const type = types.find((candidate) => /relate/i.test(candidate.name)) ?? types[0];
      if (!type) throw new Error('This site has no issue link types to link requests with.');
      const body = { type: { name: type.name }, inwardIssue: { key: requestKey }, outwardIssue: { key: issueKey } };
      await readJson(await request(route`/rest/api/3/issueLink`, jsonRequest('POST', body)), `Link ${requestKey} to ${issueKey}`);
    },

    async createIssue({ projectKey, summary, description }) {
      const meta = await getJson(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, `Read issue types of ${projectKey}`);
      const issueType = pickIssueType(meta.issueTypes ?? []);
      if (!issueType) throw new Error(`Project ${projectKey} has no issue type that can hold a feature.`);
      const fields = { project: { key: projectKey }, summary, issuetype: { id: issueType.id }, description: textToAdf(description) };
      const created = await readJson(await request(route`/rest/api/3/issue`, jsonRequest('POST', { fields })), 'Create feature issue');
      return created.key;
    },
  };
}
