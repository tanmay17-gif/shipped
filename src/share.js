import { createLedger } from './lib/ledger.js';
import { escapeHtml, tokensMatch } from './lib/security.js';
import { emptySnapshot, isMonth, monthOf } from './lib/wrapped.js';

const SLIDE_SECONDS = 7;
const SLIDE_COUNT = 5;
const FLOATING_NAMES = 12;

const STYLES = `
@property --n{syntax:'<integer>';initial-value:0;inherits:false}
*{box-sizing:border-box;margin:0}
body{font:16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;background:#0b0b14;color:#fff;overflow:hidden}
.deck{position:fixed;inset:0}
.slide{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.2rem;padding:2rem;text-align:center;
  animation:show ${SLIDE_SECONDS * SLIDE_COUNT}s infinite both;animation-delay:calc(var(--i)*${SLIDE_SECONDS}s)}
.s0{background:linear-gradient(135deg,#4c1d95,#be185d)}
.s1{background:linear-gradient(135deg,#0f766e,#1d4ed8)}
.s2{background:linear-gradient(135deg,#b45309,#be123c)}
.s3{background:linear-gradient(135deg,#1e3a8a,#6d28d9)}
.s4{background:linear-gradient(135deg,#111827,#4338ca)}
h1{font-size:clamp(2.2rem,7vw,5rem);letter-spacing:-.03em}
h2{font-size:clamp(1.2rem,3vw,2rem);font-weight:500;opacity:.85}
.big{font-size:clamp(5rem,22vw,14rem);font-weight:800;line-height:1;letter-spacing:-.05em}
.count{--n:0;counter-reset:num var(--n);animation:count ${SLIDE_SECONDS * SLIDE_COUNT}s infinite both;animation-delay:calc(var(--i)*${SLIDE_SECONDS}s)}
.count::after{content:counter(num)}
.rise{animation:rise ${SLIDE_SECONDS * SLIDE_COUNT}s infinite both;animation-delay:calc(var(--i)*${SLIDE_SECONDS}s + var(--d,0s))}
.names{position:absolute;inset:0;pointer-events:none}
.names span{position:absolute;left:var(--x);top:var(--y);font-size:1.1rem;opacity:0;white-space:nowrap;
  animation:float ${SLIDE_SECONDS * SLIDE_COUNT}s infinite both;animation-delay:calc(var(--i)*${SLIDE_SECONDS}s + var(--d))}
.builders{list-style:none;padding:0;display:grid;gap:1rem;min-width:min(90vw,26rem)}
.builders li{display:flex;align-items:center;gap:1rem;text-align:left;background:rgba(255,255,255,.12);border-radius:1rem;padding:.8rem 1.2rem}
.avatar{width:3rem;height:3rem;border-radius:50%;background:#fff;color:#4338ca;display:grid;place-items:center;font-weight:700}
.builders small{display:block;opacity:.75}
blockquote{font-size:clamp(1.4rem,4vw,2.6rem);font-weight:600;max-width:42rem}
.muted{opacity:.7;font-size:.95rem}
.dots{position:fixed;bottom:1.2rem;left:0;right:0;display:flex;justify-content:center;gap:.6rem;z-index:2}
.dots i{width:.6rem;height:.6rem;border-radius:50%;background:#fff;animation:dot ${SLIDE_SECONDS * SLIDE_COUNT}s infinite both;animation-delay:calc(var(--i)*${SLIDE_SECONDS}s)}
@keyframes show{0%{opacity:0;visibility:hidden}1.5%,18.5%{opacity:1;visibility:visible}20%,100%{opacity:0;visibility:hidden}}
@keyframes rise{0%,1%{opacity:0;transform:translateY(24px)}4%,18.5%{opacity:1;transform:none}20%,100%{opacity:0}}
@keyframes float{0%,1%{opacity:0;transform:translateY(30px)}6%,16%{opacity:.9;transform:translateY(-10px)}20%,100%{opacity:0;transform:translateY(-40px)}}
@keyframes count{0%,1.5%{--n:0}9%,100%{--n:var(--to)}}
@keyframes dot{0%{opacity:.3}1.5%,18.5%{opacity:1}20%,100%{opacity:.3}}
@media (prefers-reduced-motion:reduce){
  body{overflow:auto}.deck{position:static}.dots{display:none}
  .slide{position:relative;min-height:100vh;animation:none;opacity:1;visibility:visible}
  .count{animation:none;--n:var(--to)}.rise,.names span{animation:none;opacity:1}.names{position:static;display:flex;flex-wrap:wrap;gap:.8rem;justify-content:center}
  .names span{position:static}
}`;

const plural = (n, one, many) => (n === 1 ? one : many);
const initials = (name) => escapeHtml(String(name).split(/\s+/).map((part) => part[0] ?? '').join('').slice(0, 2).toUpperCase());

const slide = (index, body) => `<section class="slide s${index}" style="--i:${index}">${body}</section>`;
const count = (index, value) => `<div class="big count" style="--i:${index};--to:${Number(value)}" role="img" aria-label="${Number(value)}"></div>`;

function floatingNames(index, names) {
  const spans = names.slice(0, FLOATING_NAMES).map((name, n) => {
    const x = 6 + ((n * 37) % 70);
    const y = n % 2 === 0 ? 8 + ((n * 11) % 22) : 68 + ((n * 7) % 20);
    return `<span style="--i:${index};--x:${x}%;--y:${y}%;--d:${(n * 0.25).toFixed(2)}s">${escapeHtml(name)}</span>`;
  });
  return `<div class="names" aria-hidden="true">${spans.join('')}</div>`;
}

function slides(snapshot) {
  const { topFeature, builders, quote } = snapshot;
  const builderRows = builders.map((builder, n) => `<li class="rise" style="--i:3;--d:${(n * 0.3).toFixed(1)}s">
      <span class="avatar">${initials(builder.displayName)}</span>
      <span>${escapeHtml(builder.displayName)}<small>${builder.featuresShipped} ${plural(builder.featuresShipped, 'feature', 'features')} · ${builder.customersReached} ${plural(builder.customersReached, 'customer', 'customers')}</small></span></li>`);
  return [
    slide(0, `<h1>${escapeHtml(snapshot.monthLabel)}, shipped.</h1>${count(0, snapshot.featuresShipped)}<h2 class="rise" style="--i:0;--d:.6s">${plural(snapshot.featuresShipped, 'feature', 'features')} shipped</h2>`),
    slide(1, `${floatingNames(1, snapshot.customerNames)}${count(1, snapshot.customersReached)}<h2 class="rise" style="--i:1;--d:.6s">${plural(snapshot.customersReached, 'customer', 'customers')} heard back from us</h2>`),
    slide(2, topFeature
      ? `<h2 class="rise" style="--i:2">Most wanted</h2><h1 class="rise" style="--i:2;--d:.4s">${escapeHtml(topFeature.summary)}</h1><h2 class="rise" style="--i:2;--d:.9s">${topFeature.customers} ${plural(topFeature.customers, 'customer', 'customers')} asked for it · ${escapeHtml(topFeature.issueKey)}</h2>`
      : `<h1 class="rise" style="--i:2">Nothing shipped yet</h1>`),
    slide(3, builderRows.length
      ? `<h1 class="rise" style="--i:3">The builders</h1><ul class="builders">${builderRows.join('')}</ul>`
      : `<h1 class="rise" style="--i:3">The builders</h1><h2>Ship something to see who made it happen.</h2>`),
    slide(4, quote
      ? `<blockquote class="rise" style="--i:4">&ldquo;${escapeHtml(quote.text)}&rdquo;</blockquote><h2 class="rise" style="--i:4;--d:.5s">${escapeHtml(quote.customerName || 'A customer')}${snapshot.companyName ? `, customer of ${escapeHtml(snapshot.companyName)}` : ''}</h2>`
      : `<blockquote class="rise" style="--i:4">Every request is a promise.</blockquote>`),
  ].join('');
}

/** Self-contained HTML (inline CSS, no scripts, no external assets) of the five Wrapped slides. */
export function renderWrappedHtml(snapshot) {
  const title = `${snapshot.monthLabel} Wrapped${snapshot.companyName ? ` · ${snapshot.companyName}` : ''}`;
  const dots = Array.from({ length: SLIDE_COUNT }, (_, index) => `<i style="--i:${index}"></i>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)}</title><style>${STYLES}</style></head>
<body><main class="deck" aria-label="${escapeHtml(title)}">${slides(snapshot)}</main><div class="dots" aria-hidden="true">${dots}</div></body></html>`;
}

const SECURITY_HEADERS = {
  'Cache-Control': ['no-store'],
  'Referrer-Policy': ['no-referrer'],
  'X-Robots-Tag': ['noindex, nofollow'],
  'Content-Security-Policy': ["default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"],
};

const notFound = () => ({
  statusCode: 404,
  headers: { ...SECURITY_HEADERS, 'Content-Type': ['text/plain; charset=utf-8'] },
  body: 'Not found',
});

/**
 * Web trigger for the investor link. Serves the stored snapshot, so no Jira call happens at view time.
 * A missing or wrong token gets the same 404 as any other path, revealing nothing.
 */
export async function run(request, _context, deps = {}) {
  const ledger = deps.ledger ?? createLedger();
  const query = request.queryParameters ?? {};
  if (!tokensMatch(query.token?.[0], await ledger.readShareToken())) return notFound();

  const month = isMonth(query.month?.[0]) ? query.month[0] : monthOf((deps.now ?? (() => new Date()))());
  const snapshot = (await ledger.getSnapshot(month)) ?? emptySnapshot(month);
  return {
    statusCode: 200,
    headers: { ...SECURITY_HEADERS, 'Content-Type': ['text/html; charset=utf-8'] },
    body: renderWrappedHtml(snapshot),
  };
}
