import { wholeDaysBetween } from './wrapped.js';

/** The default before the v3 smart lines; saved copies of it are upgraded to the current default. */
export const LEGACY_DEFAULT_MESSAGE_TEMPLATE = [
  'Hi {customerFirstName},',
  '',
  'On {requestedOn} you asked us: "{customerWords}".',
  '',
  'Good news: {featureSummary} is live today.',
  '',
  'Thank you for helping shape {companyName}.',
  'The {companyName} team',
].join('\n');

export const DEFAULT_MESSAGE_TEMPLATE = [
  'Hi {customerFirstName},',
  '',
  '{askLine}',
  '',
  'Good news: {featureSummary} is live today.{crowdLine}{patienceLine}',
  '',
  'Thank you for helping shape {companyName}.',
  'The {companyName} team',
].join('\n');

export const DEFAULT_THANK_TEMPLATE = '🚀 Shipped to {customerCount} customers. Thanks {builders}!';

const VARIABLE = /\{(\w+)\}/g;

/** Replaces `{name}` placeholders. Unknown placeholders are kept verbatim so typos stay visible. */
export function renderTemplate(template, variables) {
  return String(template).replace(VARIABLE, (match, name) =>
    Object.hasOwn(variables, name) ? String(variables[name]) : match,
  );
}

export function firstName(displayName) {
  const first = String(displayName ?? '').trim().split(/\s+/)[0];
  // New JSM customers often have their email address as their display name.
  if (!first || first.includes('@')) return 'there';
  return first;
}

/** "2026-11-04T09:30:00.000+0000" -> "4 November 2026". Falls back to "recently" for missing or invalid dates. */
export function formatRequestedOn(isoDate) {
  const date = new Date(isoDate);
  if (!isoDate || Number.isNaN(date.getTime())) return 'recently';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

const WORDS_LIMIT = 120;
const TRAILING_PUNCTUATION = /[\s.,;:!?\u2026\-\u2013\u2014]+$/;

/**
 * The customer's own words for `{customerWords}`: the request summary, or the first sentence of the
 * description when there is no summary. Capped at ~120 chars at a word boundary, no trailing punctuation.
 */
export function customerWords({ summary, description } = {}) {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  let words = clean(summary);
  if (!words) words = clean(String(description ?? '').trim().split(/(?<=[.!?])\s|\n/)[0]);
  if (words.length > WORDS_LIMIT) {
    const head = words.slice(0, WORDS_LIMIT + 1);
    const boundary = head.lastIndexOf(' ');
    words = boundary > 0 ? head.slice(0, boundary) : words.slice(0, WORDS_LIMIT);
  }
  return words.replace(TRAILING_PUNCTUATION, '');
}

export const CROWD_MIN_OTHERS = 2;
export const PATIENCE_MIN_DAYS = 30;
export const OPT_OUT_LABEL = 'shipped-optout';

/** The line that names what the customer asked: single ask, or a repeat ask. */
export function askLine({ requestCount = 1, requestedOn, words }) {
  return requestCount >= 2
    ? `You asked about this ${requestCount} times \u2014 the last on ${requestedOn}: "${words}".`
    : `On ${requestedOn} you asked us: "${words}".`;
}

/** Blank-line prefixed, or empty. */
export const crowdLine = (othersCount) =>
  othersCount >= CROWD_MIN_OTHERS ? `\n\nYou weren't alone: ${othersCount} other customers asked for the same thing.` : '';

export const patienceLine = (daysWaited) =>
  daysWaited >= PATIENCE_MIN_DAYS ? `\n\nThanks for your patience over the last ${daysWaited} days.` : '';

const customerKey = (request) => String(request.customerName ?? '').trim().toLowerCase() || `request:${request.key}`;

/**
 * Per-request facts for the smart message lines, from every request linked to one feature.
 * A customer with several requests is told about the latest one and how often they asked;
 * `othersCount` is the number of other distinct customers; `daysWaited` is their longest wait.
 * `linked`: [{ key, customerName, requestedAt, summary, description }]. Returns Map requestKey -> facts.
 */
export function customerFacts(linked, now) {
  const groups = new Map();
  for (const request of linked) {
    const id = customerKey(request);
    groups.set(id, [...(groups.get(id) ?? []), request]);
  }
  const facts = new Map();
  for (const group of groups.values()) {
    const time = (request) => Date.parse(request.requestedAt ?? '');
    const latest = group.reduce((best, request) => ((Number.isNaN(time(best)) ? -Infinity : time(best)) <= (Number.isNaN(time(request)) ? -Infinity : time(request)) ? request : best));
    const waits = group.map((request) => wholeDaysBetween(request.requestedAt, now.toISOString())).filter((days) => days !== null);
    for (const request of group) {
      facts.set(request.key, {
        requestedAt: latest.requestedAt,
        requestSummary: latest.summary,
        requestDescription: latest.description,
        requestCount: group.length,
        othersCount: groups.size - 1,
        daysWaited: waits.length ? Math.max(...waits) : null,
      });
    }
  }
  return facts;
}

/** The public comment a customer receives on their JSM request. */
export function renderShipMessage({ settings, customerName, featureSummary, requestedAt, requestSummary, requestDescription, requestCount = 1, othersCount = 0, daysWaited = null }) {
  const words = customerWords({ summary: requestSummary, description: requestDescription }) || featureSummary;
  const requestedOn = formatRequestedOn(requestedAt);
  return renderTemplate(settings.messageTemplate, {
    customerFirstName: firstName(customerName),
    featureSummary,
    requestedOn,
    customerWords: words,
    companyName: settings.companyName || 'product',
    daysWaited: daysWaited ?? 0,
    requestCount,
    othersCount,
    askLine: askLine({ requestCount, requestedOn, words }),
    crowdLine: crowdLine(othersCount),
    patienceLine: patienceLine(daysWaited ?? 0),
  });
}

const paragraph = (content) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content }] });
const text = (value) => ({ type: 'text', text: value });
const mention = ({ accountId, displayName }) => ({ type: 'mention', attrs: { id: accountId, text: `@${displayName}` } });

function joinWithCommas(nodes) {
  return nodes.flatMap((node, index) => (index === 0 ? [node] : [text(index === nodes.length - 1 ? ' and ' : ', '), node]));
}

/**
 * The internal comment on the dev issue, as ADF so builders get real @mentions.
 * `{builders}` becomes mention nodes; with no builders it reads "the team".
 */
export function buildThanksComment({ settings, customerCount, builders }) {
  const [before, ...rest] = String(settings.thankTemplate).split('{builders}');
  const fill = (segment) => renderTemplate(segment, { customerCount });
  const people = builders.length ? joinWithCommas(builders.map(mention)) : [text('the team')];
  const nodes = [before, ...rest].flatMap((segment, index) =>
    index === 0 ? [text(fill(segment))] : [...people, text(fill(segment))],
  ).filter((node) => node.type !== 'text' || node.text !== '');
  return paragraph(nodes);
}

/** Plain-text rendering of the thanks comment, for the panel preview. */
export function renderThanksPreview({ settings, customerCount, builders }) {
  const names = builders.length ? builders.map((b) => `@${b.displayName}`).join(', ') : 'the team';
  return renderTemplate(String(settings.thankTemplate).replaceAll('{builders}', names), { customerCount });
}
