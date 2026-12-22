import { route } from '@forge/api';
import { jsonRequest, readJson, requestConfluenceAsApp } from './http.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Release notes · December 2026" for "2026-12". */
export const releasePageTitle = (month) => `Release notes · ${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** Escapes text for Confluence storage-format XHTML (element content and attribute values). */
export const escapeXml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** First non-empty paragraph of a plain-text description. */
export const firstParagraph = (text) =>
  String(text ?? '').split(/\n+/).map((line) => line.trim()).find(Boolean) ?? '';

/**
 * The storage-format section appended to the month's release notes page.
 * Every piece of user text is escaped; `quote` is `{ text, customer }` or null.
 */
export function buildReleaseSection({ summary, description, customers, accounts, quote, builders }) {
  const parts = [`<h2>${escapeXml(summary)}</h2>`];
  const paragraph = firstParagraph(description);
  if (paragraph) parts.push(`<p>${escapeXml(paragraph)}</p>`);
  const requested = accounts > 0
    ? `Requested by ${plural(customers, 'customer', 'customers')} across ${plural(accounts, 'account', 'accounts')}`
    : `Requested by ${plural(customers, 'customer', 'customers')}`;
  parts.push(`<p>${escapeXml(requested)}</p>`);
  if (quote?.text) {
    const who = quote.customer ? ` — ${quote.customer}` : '';
    parts.push(`<blockquote><p>${escapeXml(`“${quote.text}”${who}`)}</p></blockquote>`);
  }
  if ((builders ?? []).length > 0) parts.push(`<p>Built by ${escapeXml(builders.join(', '))}</p>`);
  return parts.join('');
}

const webUrl = (page) => (page?._links?.base && page?._links?.webui ? `${page._links.base}${page._links.webui}` : null);

/** Confluence Cloud REST v2 calls the Marketing route needs. `request` is injectable for tests. */
export function createConfluenceClient(request = requestConfluenceAsApp) {
  const getJson = async (target, label) => readJson(await request(target, { headers: { Accept: 'application/json' } }), label);

  async function spaceIdOf(spaceKey) {
    const result = await getJson(route`/wiki/api/v2/spaces?${new URLSearchParams({ keys: spaceKey })}`, 'Find Confluence space');
    const space = (result.results ?? [])[0];
    if (!space) throw new Error(`Confluence space ${spaceKey} was not found`);
    return space.id;
  }

  return {
    async listSpaces() {
      const result = await getJson(route`/wiki/api/v2/spaces?limit=50`, 'List Confluence spaces');
      return (result.results ?? []).map(({ key, name }) => ({ key, name }));
    },

    /** Appends `section` to the page `title` of the space, creating the page when missing. */
    async publishSection({ spaceKey, title, section }) {
      const spaceId = await spaceIdOf(spaceKey);
      const found = await getJson(route`/wiki/api/v2/pages?${new URLSearchParams({ 'space-id': spaceId, title })}`, 'Find release notes page');
      const existing = (found.results ?? []).find((page) => page.title === title);
      if (!existing) {
        const body = { spaceId, status: 'current', title, body: { representation: 'storage', value: section } };
        const created = await readJson(await request(route`/wiki/api/v2/pages`, jsonRequest('POST', body)), 'Create release notes page');
        return { status: 'drafted', pageTitle: title, url: webUrl(created) };
      }
      const page = await getJson(route`/wiki/api/v2/pages/${String(existing.id)}?body-format=storage`, 'Read release notes page');
      const value = `${page.body?.storage?.value ?? ''}${section}`;
      const body = { id: page.id, status: 'current', title, body: { representation: 'storage', value }, version: { number: (page.version?.number ?? 1) + 1 } };
      const updated = await readJson(await request(route`/wiki/api/v2/pages/${String(page.id)}`, jsonRequest('PUT', body)), 'Update release notes page');
      return { status: 'updated', pageTitle: title, url: webUrl(updated) ?? webUrl(page) };
    },
  };
}
