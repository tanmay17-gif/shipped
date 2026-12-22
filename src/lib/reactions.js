import { adfToText, projectKeyOf } from './jira.js';

export const REPLY_TEXT_LIMIT = 280;

/** Plain text of a comment body (ADF or string), whitespace collapsed, capped at 280 chars. */
export function replyText(body) {
  const text = adfToText(body).replace(/\s+/g, ' ').trim();
  return text.length > REPLY_TEXT_LIMIT ? text.slice(0, REPLY_TEXT_LIMIT - 1).trimEnd() + '…' : text;
}

/**
 * Decides whether a comment is a customer reaction to a shipped feature, and builds it.
 * Rules: the issue is in the JSM project; the comment is public and written by the request's reporter;
 * the request is linked to a shipped feature; the comment is newer than that feature's ship time.
 * `shippedFeatures`: [{ featureKey, shippedAt }] for the shipped dev issues linked to the request.
 * Returns `{ reaction }` or `{ ignored: reason }`.
 */
export function evaluateReaction({ jsmProjectKey, requestKey, comment, isPublic, reporter, shippedFeatures }) {
  if (projectKeyOf(requestKey) !== jsmProjectKey) return { ignored: 'other-project' };
  if (isPublic !== true) return { ignored: 'not-public' };
  if (!reporter?.accountId || comment?.author?.accountId !== reporter.accountId) return { ignored: 'not-reporter' };
  if (shippedFeatures.length === 0) return { ignored: 'no-shipped-feature' };

  const created = Date.parse(comment.created);
  if (Number.isNaN(created)) return { ignored: 'no-date' };
  const after = shippedFeatures
    .filter((feature) => created > Date.parse(feature.shippedAt))
    .sort((a, b) => (a.shippedAt < b.shippedAt ? 1 : -1));
  if (after.length === 0) return { ignored: 'before-ship' };

  const text = replyText(comment.body);
  if (!text) return { ignored: 'empty' };
  return {
    reaction: {
      featureKey: after[0].featureKey,
      requestKey,
      customer: reporter.displayName ?? 'A customer',
      text,
      at: new Date(created).toISOString(),
    },
  };
}
