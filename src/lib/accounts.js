// Accounts = JSM Organizations. A request with no organization is an individual customer.

export const ORG_FIELD_SCHEMA = 'com.atlassian.servicedesk:sd-customer-organizations';

/** The Organizations field id from the output of GET /rest/api/3/field, or null. */
export const findOrganizationFieldId = (fields) =>
  (Array.isArray(fields) ? fields : []).find((field) => field?.schema?.custom === ORG_FIELD_SCHEMA)?.id ?? null;

/** First organization name in a field value (an array of `{ name }`, a single object or a string), or null. */
export function organizationName(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  for (const entry of list) {
    const name = String(typeof entry === 'string' ? entry : entry?.name ?? '').trim();
    if (name) return name;
  }
  return null;
}

/** Groups requests (each with an optional `organization` name) into accounts, biggest first, plus the individual count. */
export function groupAccounts(requests) {
  const counts = new Map();
  let individuals = 0;
  for (const request of requests ?? []) {
    const name = request?.organization;
    if (!name) {
      individuals += 1;
      continue;
    }
    const id = name.toLowerCase();
    const entry = counts.get(id) ?? { name, requests: 0 };
    entry.requests += 1;
    counts.set(id, entry);
  }
  const accounts = [...counts.values()].sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));
  return { accounts, individuals };
}

/** Distinct organization names (case-insensitive, first spelling wins), in first-seen order. */
export function distinctAccountNames(requests) {
  const seen = new Map();
  for (const request of requests ?? []) {
    const name = request?.organization;
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()];
}
