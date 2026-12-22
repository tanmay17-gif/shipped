import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const generateToken = () => randomBytes(32).toString('hex');

/**
 * Constant-time string comparison. Both inputs are hashed first so the
 * comparison length never depends on (or leaks) the secret's length.
 */
export function tokensMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected === '') return false;
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
