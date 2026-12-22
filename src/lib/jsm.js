import { route } from '@forge/api';
import { organizationName } from './accounts.js';
import { adfToText } from './jira.js';
import { OPT_OUT_LABEL } from './message.js';
import { jsonRequest, readJson, requestAsApp } from './http.js';

const DESCRIPTION_LIMIT = 500;

/** True when a Jira `labels` array carries the opt-out label (case-insensitive). */
export const hasOptOutLabel = (labels) =>
  Array.isArray(labels) && labels.some((label) => typeof label === 'string' && label.toLowerCase() === OPT_OUT_LABEL);

/** Open requests that nobody has linked to a dev issue yet, shaped for the inbox and for Scout. */
export function unlinkedRequests(issues) {
  return issues
    .filter((issue) => (issue.fields.issuelinks ?? []).length === 0)
    .map((issue) => ({
      key: issue.key,
      summary: issue.fields.summary,
      description: adfToText(issue.fields.description).slice(0, DESCRIPTION_LIMIT),
      reporter: issue.fields.reporter?.displayName ?? 'Unknown customer',
      createdAt: issue.fields.created,
    }));
}

/** JSM calls the app needs. `request` and the Jira client are injectable for tests. */
export function createJsmClient(jira, request = requestAsApp) {
  return {
    /**
     * Who asked and when. Uses the service desk API; if that is unavailable for the
     * request (for example a project without service desk), falls back to the issue's own fields.
     */
    async getRequestInfo(requestKey, orgFieldId = null) {
      // Organization and labels live on the Jira issue. A failed read leaves them unknown;
      // `labelsUnknown` lets the broadcast hold the request back rather than guess the opt-out.
      const extrasOf = async () => {
        try {
          const fields = (await jira.getIssue(requestKey, [...(orgFieldId ? [orgFieldId] : []), 'labels'])).fields ?? {};
          return { organization: orgFieldId ? organizationName(fields[orgFieldId]) : null, optedOut: hasOptOutLabel(fields.labels), labelsUnknown: false };
        } catch {
          return { organization: null, optedOut: false, labelsUnknown: true };
        }
      };
      try {
        const desk = await readJson(
          await request(route`/rest/servicedeskapi/request/${requestKey}`, { headers: { Accept: 'application/json' } }),
          `Read request ${requestKey}`,
        );
        const field = (id) => desk.requestFieldValues?.find((entry) => entry.fieldId === id)?.value;
        return {
          customerName: desk.reporter?.displayName ?? 'there',
          requestedAt: desk.createdDate?.iso8601,
          summary: field('summary'),
          description: String(field('description') ?? '').slice(0, DESCRIPTION_LIMIT),
          ...(await extrasOf()),
        };
      } catch {
        const issue = await jira.getIssue(requestKey, ['reporter', 'created', 'summary', 'description', 'labels', ...(orgFieldId ? [orgFieldId] : [])]);
        return {
          customerName: issue.fields.reporter?.displayName ?? 'there',
          requestedAt: issue.fields.created,
          summary: issue.fields.summary,
          description: adfToText(issue.fields.description).slice(0, DESCRIPTION_LIMIT),
          organization: orgFieldId ? organizationName(issue.fields[orgFieldId]) : null,
          optedOut: hasOptOutLabel(issue.fields.labels),
          labelsUnknown: false,
        };
      }
    },

    /** Posts a customer-visible comment; JSM emails the customer when `public` is true. */
    async addPublicComment(requestKey, text) {
      const response = await request(
        route`/rest/servicedeskapi/request/${requestKey}/comment`,
        jsonRequest('POST', { body: text, public: true }),
      );
      await readJson(response, `Public comment on ${requestKey}`);
    },

    /** One comment of a request, with whether the customer can see it (`public`). */
    async getRequestComment(requestKey, commentId) {
      return readJson(
        await request(route`/rest/servicedeskapi/request/${requestKey}/comment/${String(commentId)}`, { headers: { Accept: 'application/json' } }),
        `Read comment ${commentId} on ${requestKey}`,
      );
    },

    /** Who asked and when for every request of the project (open or not), keyed by request key. */
    async listRequestInfo(jsmProjectKey, orgFieldId = null) {
      const issues = await jira.searchIssues(`project = "${jsmProjectKey}" ORDER BY created DESC`, ['reporter', 'created', ...(orgFieldId ? [orgFieldId] : [])]);
      return new Map(
        issues.map((issue) => [
          issue.key,
          {
            customerName: issue.fields.reporter?.displayName ?? 'A customer',
            createdAt: issue.fields.created,
            organization: orgFieldId ? organizationName(issue.fields[orgFieldId]) : null,
          },
        ]),
      );
    },

    async listUnlinkedRequests(jsmProjectKey) {
      const jql = `project = "${jsmProjectKey}" AND statusCategory != Done ORDER BY created DESC`;
      const issues = await jira.searchIssues(jql, ['summary', 'description', 'reporter', 'issuelinks', 'created']);
      return unlinkedRequests(issues);
    },
  };
}
