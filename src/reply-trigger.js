import { defaultDeps } from './broadcast.js';
import { projectKeyOf } from './lib/jira.js';
import { evaluateReaction } from './lib/reactions.js';

/** Dev issues linked to the request that already shipped, with their latest successful ship time. */
async function shippedFeaturesOf(request, settings, ledger) {
  const keys = new Set(
    (request.fields.issuelinks ?? [])
      .map((link) => (link.inwardIssue ?? link.outwardIssue)?.key)
      .filter((key) => key && projectKeyOf(key) === settings.devProjectKey),
  );
  const found = [];
  for (const featureKey of keys) {
    if (!(await ledger.isShipLocked(featureKey))) continue;
    const [latest] = (await ledger.listShipEventsByIssue(featureKey))
      .filter((event) => event.status !== 'failed')
      .sort((a, b) => (a.shippedAt < b.shippedAt ? 1 : -1));
    if (latest) found.push({ featureKey, shippedAt: latest.shippedAt });
  }
  return found;
}

/**
 * Handler for `avi:jira:commented:issue`: keeps a customer's public reply to a shipped feature
 * so Wrapped can quote it. Everything else (including the app's own comments) is ignored.
 */
export async function run(event, _context, deps = defaultDeps()) {
  const requestKey = event.issue?.key;
  const comment = event.comment;
  if (!requestKey || !comment?.id) return { status: 'ignored', reason: 'no-comment' };

  const settings = await deps.ledger.getSettings();
  if (projectKeyOf(requestKey) !== settings.jsmProjectKey) return { status: 'ignored', reason: 'other-project' };

  const request = await deps.jira.getIssue(requestKey, ['reporter', 'issuelinks']);
  const isPublic = typeof comment.jsdPublic === 'boolean' ? comment.jsdPublic : (await deps.jsm.getRequestComment(requestKey, comment.id)).public;
  const result = evaluateReaction({
    jsmProjectKey: settings.jsmProjectKey,
    requestKey,
    comment,
    isPublic,
    reporter: request.fields.reporter,
    shippedFeatures: isPublic ? await shippedFeaturesOf(request, settings, deps.ledger) : [],
  });
  if (!result.reaction) return { status: 'ignored', reason: result.ignored };

  const stored = await deps.ledger.addReaction(result.reaction);
  console.log(`Customer reply on ${requestKey} for ${result.reaction.featureKey}: ${stored ? 'stored' : 'duplicate'}`);
  return { status: stored ? 'stored' : 'ignored', ...(stored ? { reaction: result.reaction } : { reason: 'duplicate' }) };
}
