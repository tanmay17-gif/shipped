import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLedger } from '../src/lib/ledger.js';
import { escapeHtml, generateToken, tokensMatch } from '../src/lib/security.js';
import { renderWrappedHtml, run } from '../src/share.js';
import { createFakeStore } from './fakes.js';

const snapshot = {
  month: '2026-12',
  monthLabel: 'December',
  companyName: 'Loop<wise>',
  featuresShipped: 3,
  customersReached: 5,
  customerNames: ['Grace <script>alert(1)</script>', 'Alan'],
  topFeature: { issueKey: 'LOOP-1', summary: '"CSV" & <b>export</b>', customers: 3 },
  builders: [{ accountId: 'a', displayName: 'Ada <img src=x onerror=1>', featuresShipped: 2, customersReached: 4 }],
  quote: { text: "I'd <3 this", customerName: 'Grace' },
};

describe('tokensMatch', () => {
  it('accepts only the identical token', () => {
    const token = generateToken();
    assert.equal(token.length, 64);
    assert.equal(tokensMatch(token, token), true);
    const flipped = token.endsWith('0') ? '1' : '0';
    assert.equal(tokensMatch(`${token.slice(0, -1)}${flipped}`, token), false);
  });

  it('rejects missing values and shorter or longer guesses without throwing', () => {
    assert.equal(tokensMatch(undefined, 'secret'), false);
    assert.equal(tokensMatch('secret', undefined), false);
    assert.equal(tokensMatch('', ''), false);
    assert.equal(tokensMatch('sec', 'secret'), false);
    assert.equal(tokensMatch('secretsecret', 'secret'), false);
  });
});

describe('escapeHtml', () => {
  it('escapes the five HTML-significant characters', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(42), '42');
  });
});

describe('renderWrappedHtml', () => {
  const html = renderWrappedHtml(snapshot);

  it('renders five slides and no scripts', () => {
    assert.equal((html.match(/<section class="slide/g) ?? []).length, 5);
    assert.doesNotMatch(html, /<script/i);
    assert.match(html, /December, shipped\./);
  });

  it('escapes every user-controlled value', () => {
    assert.doesNotMatch(html, /<b>export|<img|alert\(1\)<\/script>|Loop<wise>/);
    assert.match(html, /Grace &lt;script&gt;/);
    assert.match(html, /&quot;CSV&quot; &amp; &lt;b&gt;export&lt;\/b&gt;/);
    assert.match(html, /I&#39;d &lt;3 this/);
  });

  it('still renders an empty month', () => {
    const empty = renderWrappedHtml({ ...snapshot, featuresShipped: 0, customersReached: 0, customerNames: [], topFeature: null, builders: [], quote: null });
    assert.match(empty, /Nothing shipped yet/);
    assert.match(empty, /Every request is a promise/);
  });
});

describe('share web trigger', () => {
  async function setup() {
    const ledger = createLedger(createFakeStore());
    const token = await ledger.rotateShareToken();
    await ledger.saveSnapshot(snapshot);
    return { deps: { ledger, now: () => new Date('2026-12-10T00:00:00Z') }, token };
  }

  it('returns 404 for a wrong, missing or never-issued token', async () => {
    const { deps, token } = await setup();
    for (const queryParameters of [{ token: ['nope'] }, {}, { token: [''] }]) {
      assert.equal((await run({ queryParameters }, {}, deps)).statusCode, 404);
    }
    const fresh = { ledger: createLedger(createFakeStore()) };
    assert.equal((await run({ queryParameters: { token: [token] } }, {}, fresh)).statusCode, 404);
  });

  it('serves the stored snapshot as HTML for the right token', async () => {
    const { deps, token } = await setup();
    const response = await run({ queryParameters: { token: [token] } }, {}, deps);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.headers['Content-Type'], ['text/html; charset=utf-8']);
    assert.match(response.body, /December, shipped\./);
  });

  it('rotating the token kills the old link', async () => {
    const { deps, token } = await setup();
    await deps.ledger.rotateShareToken();
    assert.equal((await run({ queryParameters: { token: [token] } }, {}, deps)).statusCode, 404);
  });

  it('shows an empty recap for a month without a snapshot', async () => {
    const { deps, token } = await setup();
    const response = await run({ queryParameters: { token: [token], month: ['2026-01'] } }, {}, deps);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /January, shipped\./);
  });
});
