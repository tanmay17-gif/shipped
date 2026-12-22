import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SETTINGS } from '../src/lib/ledger.js';
import {
  buildThanksComment,
  customerWords,
  firstName,
  formatRequestedOn,
  renderShipMessage,
  renderTemplate,
  renderThanksPreview,
} from '../src/lib/message.js';

describe('renderTemplate', () => {
  it('replaces every occurrence of a known variable', () => {
    assert.equal(renderTemplate('{a} and {a}', { a: 'x' }), 'x and x');
  });

  it('leaves unknown placeholders visible instead of dropping them', () => {
    assert.equal(renderTemplate('Hi {nope}', { a: 'x' }), 'Hi {nope}');
  });

  it('does not re-interpret placeholders inside substituted values', () => {
    assert.equal(renderTemplate('{a}', { a: '{b}', b: 'leak' }), '{b}');
  });
});

describe('firstName / formatRequestedOn', () => {
  it('takes the first word and falls back to "there"', () => {
    assert.equal(firstName('  Grace Hopper '), 'Grace');
    assert.equal(firstName(''), 'there');
    assert.equal(firstName(null), 'there');
  });

  it('formats an ISO date in UTC and tolerates garbage', () => {
    assert.equal(formatRequestedOn('2026-11-04T23:30:00.000+0000'), '4 November 2026');
    assert.equal(formatRequestedOn('not a date'), 'recently');
    assert.equal(formatRequestedOn(undefined), 'recently');
  });
});

describe('renderShipMessage', () => {
  const settings = { ...DEFAULT_SETTINGS, companyName: 'Loopwise' };

  it('fills every template variable of the default message', () => {
    const text = renderShipMessage({
      settings,
      customerName: 'Grace Hopper',
      featureSummary: 'CSV export',
      requestedAt: '2026-11-04T09:30:00.000Z',
      requestSummary: 'Please let me export to CSV.',
    });
    assert.equal(
      text,
      'Hi Grace,\n\nOn 4 November 2026 you asked us: "Please let me export to CSV".\n\n' +
        'Good news: CSV export is live today.\n\nThank you for helping shape Loopwise.\nThe Loopwise team',
    );
  });

  it('keeps a saved custom template without {customerWords} working', () => {
    const custom = { ...settings, messageTemplate: 'Hey {customerFirstName}: {featureSummary} shipped' };
    assert.equal(renderShipMessage({ settings: custom, customerName: 'Al B', featureSummary: 'X' }), 'Hey Al: X shipped');
  });

  it('falls back to the feature summary when the request has no words', () => {
    const text = renderShipMessage({ settings, customerName: 'Al', featureSummary: 'Dark mode', requestedAt: null });
    assert.match(text, /you asked us: "Dark mode"\./);
  });

  it('uses a neutral company name when none is configured', () => {
    const text = renderShipMessage({ settings: DEFAULT_SETTINGS, customerName: 'Al', featureSummary: 'X', requestedAt: null });
    assert.match(text, /The product team$/);
  });
});

describe('customerWords', () => {
  it('uses the summary and strips trailing punctuation', () => {
    assert.equal(customerWords({ summary: '  Dark mode please!!  ' }), 'Dark mode please');
    assert.equal(customerWords({ summary: 'Could you add SSO...' }), 'Could you add SSO');
  });

  it('falls back to the first sentence of the description', () => {
    assert.equal(customerWords({ summary: '', description: 'We need exports. They are slow today.' }), 'We need exports');
    assert.equal(customerWords({ description: 'First line\nSecond line' }), 'First line');
  });

  it('trims long text at a word boundary within 120 chars', () => {
    const long = 'word '.repeat(40).trim();
    const out = customerWords({ summary: long });
    assert.ok(out.length <= 120);
    assert.equal(out, 'word '.repeat(24).trim());
    const mid = `${'a'.repeat(100)} ${'b'.repeat(50)}`;
    assert.equal(customerWords({ summary: mid }), 'a'.repeat(100));
  });

  it('hard-cuts a single endless word and handles nothing', () => {
    assert.equal(customerWords({ summary: 'x'.repeat(300) }).length, 120);
    assert.equal(customerWords({}), '');
  });
});

describe('thanks comment', () => {
  const settings = DEFAULT_SETTINGS;
  const ada = { accountId: 'a1', displayName: 'Ada' };
  const alan = { accountId: 'a2', displayName: 'Alan' };
  const flat = (doc) => doc.content[0].content;

  it('builds ADF with real mention nodes for each builder', () => {
    const nodes = flat(buildThanksComment({ settings, customerCount: 3, builders: [ada, alan] }));
    assert.deepEqual(nodes.filter((n) => n.type === 'mention').map((n) => n.attrs.id), ['a1', 'a2']);
    assert.equal(nodes[0].text, '🚀 Shipped to 3 customers. Thanks ');
    assert.equal(nodes.at(-1).text, '!');
  });

  it('says "the team" when nobody is assigned', () => {
    const nodes = flat(buildThanksComment({ settings, customerCount: 1, builders: [] }));
    assert.equal(nodes.map((n) => n.text).join(''), '🚀 Shipped to 1 customers. Thanks the team!');
  });

  it('renders a plain-text preview with @names', () => {
    assert.equal(
      renderThanksPreview({ settings, customerCount: 2, builders: [ada, alan] }),
      '🚀 Shipped to 2 customers. Thanks @Ada, @Alan!',
    );
  });
});
