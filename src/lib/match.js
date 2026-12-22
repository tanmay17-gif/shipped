// Scout matchmaking: deterministic, free, no LLM. Pure functions only (see CONTRACT.md, "Scout matchmaking").

export const MATCH_THRESHOLD = 0.18;
export const HIGH_CONFIDENCE = 0.35;
export const MAX_TERMS = 4;
export const DESCRIPTION_CHARS = 500;
export const RECENT_SHIPPED_DAYS = 30;

const DAY_MS = 86_400_000;

export const STOPWORDS = new Set([
  // English
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'is', 'are',
  'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that', 'these', 'those', 'i', 'we', 'you', 'he', 'she', 'they', 'me',
  'my', 'our', 'your', 'us', 'them', 'their', 'do', 'does', 'did', 'can', 'will', 'should', 'have', 'has', 'had', 'not',
  'no', 'so', 'how', 'what', 'when', 'why', 'there', 'any', 'all', 'some', 'about', 'also', 'just', 'up', 'out', 'into',
  'than', 'then', 'too', 'very', 'get', 'got', 'one', 'every', 'each', 'more', 'most', 'who', 'which', 'where', 'am',
  // support filler
  'please', 'hi', 'hello', 'hey', 'thanks', 'thank', 'would', 'could', 'need', 'want', 'able', 'feature', 'request',
  'add', 'support', 'app', 'wish', 'love', 'like', 'way',
]);

// Surface word (or its light stem) -> canonical word.
export const SYNONYMS = Object.freeze({
  csv: 'export', spreadsheet: 'export', excel: 'export',
  sso: 'login', okta: 'login', saml: 'login',
  dark: 'theme', night: 'theme',
  mobile: 'phone', offline: 'phone',
  slack: 'notify', alert: 'notify', reminder: 'notify',
  recurring: 'repeat',
});

const URL_PATTERN = /https?:\/\/\S+|www\.\S+/g;

/** Light stemmer: plural, then `ing` / `ed` (only while the stem stays at 3+ letters), then a trailing `e`. */
export function stem(word) {
  let s = word;
  if (s.length > 4 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 4 && /(s|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith('s') && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);

  const suffix = ['ing', 'ed'].find((candidate) => s.endsWith(candidate) && s.length - candidate.length >= 3);
  if (suffix) {
    s = s.slice(0, -suffix.length);
    if (/([^aeiouls])\1$/.test(s)) s = s.slice(0, -1);
  }
  if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
  return s;
}

/** Text -> terms (synonym-folded stems) with the first original word seen for each. Stopwords are dropped. */
export function tokenize(text) {
  const words = String(text ?? '')
    .toLowerCase()
    .replace(URL_PATTERN, ' ')
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2 && !/^\d+$/.test(word) && !STOPWORDS.has(word));
  return words.map((word) => {
    const base = stem(word);
    const canonical = SYNONYMS[word] ?? SYNONYMS[base];
    return { term: canonical ? stem(canonical) : base, word };
  });
}

const textOf = (item) => `${item.summary ?? ''} ${String(item.description ?? '').slice(0, DESCRIPTION_CHARS)}`;

function toDoc(item) {
  const counts = new Map();
  const words = new Map();
  for (const { term, word } of tokenize(textOf(item))) {
    counts.set(term, (counts.get(term) ?? 0) + 1);
    if (!words.has(term)) words.set(term, word);
  }
  return { counts, words };
}

const round = (value) => Math.round(value * 100) / 100;

/**
 * Best open (or recently shipped) feature for every request, by TF-IDF cosine similarity.
 * `requests`: [{ key, summary, description }], `features`: [{ issueKey, summary, description }],
 * `dismissed`: { [requestKey]: [featureKey] } pairs that are never suggested again.
 * Returns Map requestKey -> null | { featureKey, featureSummary, score, confidence, matchedTerms }.
 */
export function suggestLinks(requests, features, dismissed = {}) {
  const requestDocs = requests.map(toDoc);
  const featureDocs = features.map(toDoc);
  const docCount = requestDocs.length + featureDocs.length;
  const df = new Map();
  for (const doc of [...requestDocs, ...featureDocs]) for (const term of doc.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const idf = (term) => Math.log((docCount + 1) / ((df.get(term) ?? 0) + 1)) + 1;
  const weigh = (doc) => {
    const weights = new Map([...doc.counts].map(([term, count]) => [term, count * idf(term)]));
    return { weights, norm: Math.sqrt([...weights.values()].reduce((sum, w) => sum + w * w, 0)) };
  };
  const featureVectors = featureDocs.map(weigh);

  const out = new Map();
  requests.forEach((request, index) => {
    const doc = requestDocs[index];
    const vector = weigh(doc);
    const skip = new Set(dismissed[request.key] ?? []);
    let best = null;
    features.forEach((feature, featureIndex) => {
      if (skip.has(feature.issueKey)) return;
      const other = featureVectors[featureIndex];
      if (vector.norm === 0 || other.norm === 0) return;
      let dot = 0;
      const shared = [];
      for (const [term, weight] of vector.weights) {
        const match = other.weights.get(term);
        if (match === undefined) continue;
        dot += weight * match;
        shared.push({ term, strength: weight * match });
      }
      const score = dot / (vector.norm * other.norm);
      if (score < MATCH_THRESHOLD) return;
      if (!best || score > best.score || (score === best.score && feature.issueKey < best.feature.issueKey)) best = { score, feature, shared };
    });
    if (!best) return out.set(request.key, null);
    const matchedTerms = [...new Set(
      best.shared
        .sort((a, b) => b.strength - a.strength || (a.term < b.term ? -1 : 1))
        .slice(0, MAX_TERMS)
        .map(({ term }) => doc.words.get(term)),
    )];
    out.set(request.key, {
      featureKey: best.feature.issueKey,
      featureSummary: best.feature.summary,
      score: round(best.score),
      confidence: best.score >= HIGH_CONFIDENCE ? 'high' : 'medium',
      matchedTerms,
    });
  });
  return out;
}

/**
 * Features worth suggesting from Jira issues: not Done, or resolved in the last 30 days.
 * `shipped` marks the recently resolved ones.
 */
export function candidateFeatures(issues, now = new Date()) {
  const cutoff = now.getTime() - RECENT_SHIPPED_DAYS * DAY_MS;
  return issues.flatMap((issue) => {
    const done = issue.fields?.status?.statusCategory?.key === 'done';
    if (done) {
      const resolved = Date.parse(issue.fields?.resolutiondate ?? '');
      if (Number.isNaN(resolved) || resolved < cutoff) return [];
    }
    return [{
      issueKey: issue.key,
      summary: issue.fields?.summary ?? issue.key,
      description: typeof issue.fields?.description === 'string' ? issue.fields.description : '',
      shipped: done,
    }];
  });
}

/** Attaches `suggestion` to each unlinked request ({ key, summary, description, ... }). */
export function withSuggestions(unlinked, features, dismissed = {}) {
  const suggestions = suggestLinks(unlinked, features, dismissed);
  return unlinked.map((request) => ({ ...request, suggestion: suggestions.get(request.key) ?? null }));
}
