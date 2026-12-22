import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { candidateFeatures, stem, suggestLinks, tokenize, withSuggestions } from '../src/lib/match.js';

const FEATURES = [
  { issueKey: 'LOOP-1', summary: 'CSV export of any dashboard', description: 'Download the numbers.' },
  { issueKey: 'LOOP-2', summary: 'Dark mode', description: '' },
  { issueKey: 'LOOP-3', summary: 'Slack alerts for failed syncs', description: '' },
  { issueKey: 'LOOP-4', summary: 'Single sign-on with Okta and SAML', description: '' },
  { issueKey: 'LOOP-5', summary: 'Recurring weekly reports', description: '' },
  { issueKey: 'LOOP-6', summary: 'Mobile app layout', description: '' },
];
const req = (key, summary, description = '') => ({ key, summary, description });
const one = (request, features = FEATURES, dismissed = {}) => suggestLinks([request], features, dismissed).get(request.key);

describe('stem / tokenize', () => {
  it('strips plurals, ing and ed only while 3+ letters remain', () => {
    assert.equal(stem('exports'), 'export');
    assert.equal(stem('exporting'), 'export');
    assert.equal(stem('exported'), 'export');
    assert.equal(stem('searches'), 'search');
    assert.equal(stem('queries'), 'query');
    assert.equal(stem('files'), stem('file'));
    assert.equal(stem('schedules'), stem('scheduling'));
    assert.equal(stem('sing'), 'sing');
    assert.equal(stem('red'), 'red');
    assert.equal(stem('access'), 'access');
  });

  it('lowercases, drops URLs, punctuation, numbers and stopwords (English and support filler)', () => {
    const terms = tokenize('Hi! Please could you add support for the CSV exports? https://acme.io/x?y=1 thanks 2024').map((t) => t.term);
    assert.deepEqual(terms, ['export', 'export']);
  });

  it('folds synonyms onto one term and keeps the original word', () => {
    const t = (text) => tokenize(text)[0];
    for (const word of ['csv', 'spreadsheet', 'Excel', 'spreadsheets']) assert.equal(t(word).term, 'export', word);
    for (const word of ['sso', 'okta', 'saml']) assert.equal(t(word).term, 'login', word);
    assert.equal(t('dark').term, t('theme').term);
    assert.equal(t('mobile').term, t('offline').term);
    assert.equal(t('Slack').term, t('reminders').term);
    assert.equal(t('alert').term, t('notify').term);
    assert.equal(t('recurring').term, t('repeat').term);
    assert.equal(t('Spreadsheet').word, 'spreadsheet');
  });
});

describe('suggestLinks', () => {
  it('matches a spreadsheet request to the CSV export feature with a high confidence', () => {
    const s = one(req('H-1', 'Can I download my dashboards as a spreadsheet?'));
    assert.equal(s.featureKey, 'LOOP-1');
    assert.equal(s.confidence, 'high');
    assert.ok(s.score >= 0.35 && s.score <= 1);
    assert.ok(s.matchedTerms.includes('spreadsheet') && s.matchedTerms.includes('dashboards'));
    assert.equal(s.featureSummary, 'CSV export of any dashboard');
  });

  it('bridges vocabulary through synonyms', () => {
    assert.equal(one(req('H-2', 'We use Okta, please let us sign in with it')).featureKey, 'LOOP-4');
    assert.equal(one(req('H-3', 'My eyes hurt, the dark theme would help')).featureKey, 'LOOP-2');
    assert.equal(one(req('H-4', 'Send me a reminder on Slack when a sync fails')).featureKey, 'LOOP-3');
    assert.equal(one(req('H-5', 'Can reports repeat every week?')).featureKey, 'LOOP-5');
  });

  it('uses the first 500 characters of the description as well', () => {
    const s = one(req('H-6', 'Trouble at night', 'It is too bright in the evening. Please give us a dark look.'));
    assert.equal(s.featureKey, 'LOOP-2');
    const late = one(req('H-7', 'Hello', `${'filler '.repeat(80)} spreadsheet export dashboard`));
    assert.equal(late, null);
  });

  it('ignores stopwords and support filler: a polite request with no content matches nothing', () => {
    assert.equal(one(req('H-8', 'Hi, please could you add this feature? Thanks, would love it')), null);
  });

  it('stems words so plurals and verb forms match', () => {
    const s = one(req('H-9', 'The failing syncs need alerts'));
    assert.equal(s.featureKey, 'LOOP-3');
  });

  it('stays below the 0.18 threshold for a weak overlap and for unrelated requests', () => {
    assert.equal(one(req('H-10', 'The invoice PDF has the wrong VAT number')), null);
    assert.equal(one(req('H-11', 'Quarterly invoice archive for auditors in Berlin, Tuesdays and Fridays, with subsidiary ledgers, tax codes, currency rounding, and export')), null);
  });

  it('reports medium confidence between 0.18 and 0.35', () => {
    const features = [{ issueKey: 'LOOP-9', summary: 'Search across the whole workspace' }, ...FEATURES];
    const s = one(req('H-12', 'Searching old comments is slow, workspace feels laggy'), features);
    assert.equal(s.featureKey, 'LOOP-9');
    assert.equal(s.confidence, 'medium');
    assert.ok(s.score >= 0.18 && s.score < 0.35);
  });

  it('never suggests a dismissed pair and falls back to the next best feature', () => {
    const request = req('H-1', 'Please add a CSV export of the dashboard');
    const features = [...FEATURES, { issueKey: 'LOOP-8', summary: 'Export dashboard to PDF' }];
    assert.equal(one(request, features).featureKey, 'LOOP-1');
    const next = one(request, features, { 'H-1': ['LOOP-1'] });
    assert.equal(next.featureKey, 'LOOP-8');
    assert.equal(one(request, FEATURES, { 'H-1': ['LOOP-1'] }), null);
    assert.equal(one(request, features, { 'OTHER-1': ['LOOP-1'] }).featureKey, 'LOOP-1');
  });

  it('caps matchedTerms at 4, strongest first, and uses the request wording', () => {
    const features = [{ issueKey: 'LOOP-1', summary: 'Export dashboard chart report team inbox weekly schedule' }];
    const s = one(req('H-1', 'Schedule weekly dashboard chart report export to team inbox'), features);
    assert.equal(s.matchedTerms.length, 4);
    assert.equal(new Set(s.matchedTerms).size, 4);
  });

  it('is deterministic and breaks equal scores by feature key', () => {
    const tied = [{ issueKey: 'LOOP-20', summary: 'Zapier' }, { issueKey: 'LOOP-10', summary: 'Zapier' }];
    assert.equal(one(req('H-1', 'Zapier'), tied).featureKey, 'LOOP-10');
    const a = JSON.stringify([...suggestLinks([req('H-1', 'csv please')], FEATURES)]);
    const b = JSON.stringify([...suggestLinks([req('H-1', 'csv please')], FEATURES)]);
    assert.equal(a, b);
  });

  it('handles empty inputs', () => {
    assert.equal(suggestLinks([], FEATURES).size, 0);
    assert.equal(one(req('H-1', 'export'), []), null);
    assert.equal(one(req('H-1', ''), FEATURES), null);
  });
});

describe('candidateFeatures / withSuggestions', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const issue = (key, category, resolutiondate) => ({ key, fields: { summary: `S ${key}`, status: { statusCategory: { key: category } }, resolutiondate, description: 'd' } });

  it('keeps open features and features shipped in the last 30 days', () => {
    const out = candidateFeatures([
      issue('L-1', 'new'), issue('L-2', 'indeterminate'),
      issue('L-3', 'done', '2026-12-01T00:00:00Z'), issue('L-4', 'done', '2026-10-01T00:00:00Z'), issue('L-5', 'done'),
    ], now);
    assert.deepEqual(out.map((f) => [f.issueKey, f.shipped]), [['L-1', false], ['L-2', false], ['L-3', true]]);
  });

  it('attaches a suggestion (or null) to each request without changing it', () => {
    const [a, b] = withSuggestions([{ key: 'H-1', summary: 'dark theme', reporter: 'Ann' }, { key: 'H-2', summary: 'banana' }], FEATURES);
    assert.equal(a.reporter, 'Ann');
    assert.equal(a.suggestion.featureKey, 'LOOP-2');
    assert.equal(b.suggestion, null);
  });
});
