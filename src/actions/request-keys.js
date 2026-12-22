/**
 * Accepts the request keys Scout passes ("HELP-1, HELP-2" or an array) and returns the valid,
 * de-duplicated keys of the JSM project. Anything else is rejected rather than silently linked.
 */
export function parseRequestKeys(input, jsmProjectKey) {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(/[\s,]+/);
  const keys = [...new Set(raw.map((key) => String(key).trim().toUpperCase()).filter(Boolean))];
  const invalid = keys.filter((key) => !new RegExp(`^${jsmProjectKey}-\\d+$`).test(key));
  if (keys.length === 0) throw new Error('No request keys were given.');
  if (invalid.length > 0) throw new Error(`Not requests of project ${jsmProjectKey}: ${invalid.join(', ')}`);
  return keys;
}
