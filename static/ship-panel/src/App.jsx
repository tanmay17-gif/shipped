import React, { useCallback, useEffect, useRef, useState } from 'react';
import { call, getContext, openUrl, openSetupPage } from './bridge.js';
import { errInfo } from './errors.js';
import Ribbon from './Ribbon.jsx';

const fmtDay = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const relDay = (d) => {
  const n = Math.round((Date.now() - new Date(d).getTime()) / 86400000);
  if (!(n >= 0)) return fmtDay(d);
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : fmtDay(d);
};
/* Message preview: paragraphs, with the customer's own quoted words set like a typed quotation. */
function Typed({ text }) {
  const paras = String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return (
    <div className="typed">
      {paras.map((p, i) => (
        <p key={i}>{p.split(/("[^"\n]+"|\u201c[^\u201d\n]+\u201d)/).map((part, j) => (j % 2 ? <q key={j} className="quote">{part.slice(1, -1)}</q> : part))}</p>
      ))}
    </div>
  );
}
/* Plain-words reason shown under a customer's name once their row is stamped. */
const reasonFor = (r, optedOut) => {
  if (r.status === 'failed') {
    const e = String(r.error || 'unknown error').replace(/\.$/, '');
    return { text: `Not delivered: ${e.charAt(0).toLowerCase()}${e.slice(1)}`, bad: true };
  }
  if (r.status === 'skipped') return optedOut ? { text: 'Not sent: customer opted out of updates' } : { text: 'Not sent: you held this customer back' };
  return null;
};
const STAGGER = 180;
const ROUTE_STAGGER = 150;
const HOLD_MS = 1000;
const RM = '(prefers-reduced-motion: reduce)';

function useReduced() {
  const [r, setR] = useState(() => matchMedia(RM).matches);
  useEffect(() => {
    const m = matchMedia(RM);
    const f = () => setR(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return r;
}

/* QR-like square grid: 7x7, three finder corners, rest seeded from the key. */
function Qr({ seed = '' }) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const cells = [];
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const finder = (x < 3 && y < 3) || (x > 3 && y < 3) || (x < 3 && y > 3);
    let on;
    if (finder) { const fx = x % 4, fy = y % 4; on = !(fx === 1 && fy === 1); }
    else { h = (Math.imul(h, 1103515245) + 12345) >>> 0; on = (h >> 16) & 1; }
    cells.push(<i key={`${x}${y}`} className={on ? 'on' : ''} />);
  }
  return <div className="qr" aria-hidden="true">{cells}</div>;
}

function Zone({ cap, children, className = '', ...rest }) {
  return <div className={`z ${className}`} {...rest}>{cap && <span className="cap">{cap}</span>}{children}</div>;
}

function Row1({ issueKey }) {
  const [proj] = (issueKey || '').split('-');
  return (
    <div className="r r1">
      <Zone cap="Service" className="svc"><span className="svc-v">Feature</span></Zone>
      <Zone cap="From">
        <span className="from-v">{issueKey || '…'}</span>
        {proj && <span className="from-s">{proj} · Release desk</span>}
      </Zone>
      <Zone className="qrz"><Qr seed={issueKey || ''} /></Zone>
    </div>
  );
}

function ErrorState({ err, onRetry }) {
  return (
    <div className="state" role="alert">
      <div className="rubber bad state-stamp" style={{ '--r': '-2deg' }}>{err.denied ? 'No clearance' : 'Lost in transit'}</div>
      <p className="state-t">{err.denied ? 'No access' : "Couldn't load demand"}</p>
      <p className="state-m">{err.denied ? "You don't have permission to ship this issue. Ask a project admin for access." : err.message}</p>
      <p className="micro code">{err.code}</p>
      {!err.denied && onRetry && <button className="btn" onClick={onRetry}>Retry</button>}
    </div>
  );
}

function Slot({ phase, status, optedOut, error }) {
  if (phase === 'transit') return <span className="slot">In transit</span>;
  if (phase === 'ready' || !status) return <span className="slot idle">—</span>;
  if (status === 'sent') return <span className="slot"><span className="rubber ok stamp-a" style={{ '--r': '-2deg' }}>Delivered</span></span>;
  if (status === 'failed') return <span className="slot"><span className="rubber bad stamp-a" style={{ '--r': '2deg' }}>Return to sender</span></span>;
  const out = optedOut || /opted out/i.test(error || '');
  return <span className="slot"><span className="rubber dashed stamp-a" style={{ '--r': '-2deg' }}>{out ? 'Opted out' : 'Held'}</span></span>;
}

/* Press-and-hold control. Reduced motion: click, then confirm. */
function HoldToShip({ n, onShip, reduced, remaining = false }) {
  const [holding, setHolding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const t = useRef(null);
  const plural = `${n} ${n === 1 ? 'customer' : 'customers'}`;
  const main = remaining ? `Ship to the remaining ${n}` : 'Hold to ship';
  const sub = remaining ? 'Hold to confirm' : `to ${plural}`;
  const stop = useCallback(() => { clearTimeout(t.current); t.current = null; setHolding(false); }, []);
  const start = useCallback(() => {
    if (t.current) return;
    setHolding(true);
    t.current = setTimeout(() => { t.current = null; onShip(); }, HOLD_MS);
  }, [onShip]);
  useEffect(() => () => clearTimeout(t.current), []);

  if (reduced) {
    return confirm ? (
      <div className="hold-confirm">
        <button className="hold plain" onClick={() => { setConfirm(false); onShip(); }}>
          <span className="hold-t">Send to {plural}</span>
        </button>
        <button className="cancel" onClick={() => setConfirm(false)}>Cancel, don't send</button>
      </div>
    ) : (
      <button className="hold plain" onClick={() => setConfirm(true)} aria-label={`Send to ${plural}`}>
        <span className="hold-t">{remaining ? main : 'Ship it'}<small className="hold-s">{remaining ? 'Click, then confirm' : `to ${plural}`}</small></span>
      </button>
    );
  }
  const isKey = (e) => e.key === ' ' || e.key === 'Enter';
  return (
    <button
      className={`hold ${holding ? 'holding' : ''}`}
      aria-label={`Press and hold to send to ${remaining ? 'the remaining ' : ''}${plural}`}
      aria-describedby="hold-hint"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); start(); }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (!isKey(e)) return; e.preventDefault(); if (!e.repeat) start(); }}
      onKeyUp={(e) => { if (isKey(e)) { e.preventDefault(); stop(); } }}
      onBlur={stop}
      onClick={(e) => e.preventDefault()}
    >
      <span className="fill" aria-hidden="true" />
      <span className="hold-t">{holding ? 'Keep holding' : main}<small className="hold-s">{holding ? `to ${plural}` : sub}</small></span>
      <span id="hold-hint" className="sr">Hold Space, Enter or the pointer for one second.</span>
    </button>
  );
}


async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

function Stub({ code, team, shown, stamp, tone, children }) {
  return (
    <div className={`stub ${shown ? 'on' : ''}`} aria-hidden={shown ? undefined : 'true'}>
      <div className="stub-h">
        <span className="tag">{code}</span>
        <span className="stub-team">{team}</span>
        {shown && stamp && <span className={`rubber stamp-a stub-stamp ${tone || ''}`} style={{ '--r': '-2deg' }}>{stamp}</span>}
      </div>
      <div className="stub-b">{children}</div>
    </div>
  );
}

function Routes({ routes, shownCount }) {
  const [copied, setCopied] = useState(false);
  const ct = useRef(null);
  useEffect(() => () => clearTimeout(ct.current), []);
  const { support, sales, marketing, finance } = routes;
  const accts = (sales?.accounts || []).slice(0, 3);
  const copy = async () => {
    if (await copyText(sales?.note || '')) {
      setCopied(true); clearTimeout(ct.current); ct.current = setTimeout(() => setCopied(false), 2000);
    }
  };
  const mk = marketing || {};
  const demoUrl = !mk.url || mk.url === '#demo';
  return (
    <div className="routes">
      <Stub code="SUP" team="Support" shown={shownCount > 0} stamp={support?.failed ? 'Partial' : 'Sent'} tone={support?.failed ? 'bad' : 'ok'}>
        <p className="stub-o">{support?.customersNotified ?? 0} {support?.customersNotified === 1 ? 'customer' : 'customers'} told</p>
        {support?.failed > 0 && <p className="stub-s warn">{support.failed} returned, can be retried</p>}
      </Stub>
      <Stub code="SAL" team="Sales" shown={shownCount > 1} stamp={copied ? 'Copied' : 'Ready'} tone={copied ? 'ok' : ''}>
        {accts.length > 0 ? (
          <ul className="stub-l">{accts.map((a) => <li key={a.name}><span>{a.name}</span><b>×{a.requests}</b></li>)}</ul>
        ) : <p className="stub-o">No linked accounts</p>}
        {sales?.individuals > 0 && <p className="stub-s">+ {sales.individuals} {sales.individuals === 1 ? 'individual' : 'individuals'}</p>}
        <button className="linkbtn stub-btn" onClick={copy}>{copied ? 'Copied to clipboard' : 'Copy sales note'}</button>
      </Stub>
      <Stub code="MKT" team="Marketing" shown={shownCount > 2}
        stamp={mk.status === 'drafted' ? 'Drafted' : mk.status === 'updated' ? 'Updated' : mk.status === 'failed' ? 'Failed' : null}
        tone={mk.status === 'failed' ? 'bad' : ''}>
        {mk.status === 'skipped' ? (
          <p className="stub-o soft">Skipped: {(mk.reason || 'No Confluence space set').replace(/^./, (c) => c.toLowerCase())}</p>
        ) : mk.status === 'failed' ? (
          <p className="stub-o"><span className="warn">Failed</span>{mk.reason ? `: ${mk.reason.replace(/^./, (c) => c.toLowerCase())}` : ''}</p>
        ) : (
          <>
            <p className="stub-o">{mk.status === 'updated' ? 'Release note updated' : 'Release note drafted'}</p>
            {demoUrl
              ? <p className="stub-s">Demo only, no page created</p>
              : <button className="linkbtn stub-btn" onClick={() => openUrl(mk.url)}>Open release note ↗</button>}
          </>
        )}
      </Stub>
      <Stub code="FIN" team="Finance" shown={shownCount > 3} stamp="Filed" tone="ok">
        <p className="stub-o">Added to {finance?.monthLabel ? `${finance.monthLabel} ` : ''}Wrapped</p>
      </Stub>
    </div>
  );
}

export default function App() {
  const [issueKey, setIssueKey] = useState(null);
  const [data, setData] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [shipping, setShipping] = useState(false);
  const [result, setResult] = useState(null);
  const [revealed, setRevealed] = useState(0);
  const [confirmResend, setConfirmResend] = useState(false);
  const [lastForce, setLastForce] = useState(false);
  const [slam, setSlam] = useState(false);
  const [held, setHeld] = useState(() => new Set());
  const [setupNote, setSetupNote] = useState('');
  const [routeCount, setRouteCount] = useState(0);
  const reduced = useReduced();
  const snap = useRef({});
  const timer = useRef(null);
  const slamT = useRef(null);

  const kick = useCallback(() => {
    clearTimeout(slamT.current); setSlam(false);
    requestAnimationFrame(() => { setSlam(true); slamT.current = setTimeout(() => setSlam(false), 420); });
  }, []);

  const load = useCallback(async (key) => {
    setError(null);
    try {
      const [d, p] = await Promise.all([call('getIssueDemand', { issueKey: key }), call('previewMessage', { issueKey: key }).catch(() => null)]);
      setData(d); setPreview(p);
    } catch (e) { setError(errInfo(e, 'Could not load demand for this issue.')); }
  }, []);

  useEffect(() => {
    (async () => {
      const ctx = await getContext();
      const key = ctx?.extension?.issue?.key || new URLSearchParams(location.search).get('issue') || 'LOOP-142';
      setIssueKey(key); load(key);
    })();
    return () => { clearInterval(timer.current); clearTimeout(slamT.current); };
  }, [load]);

  useEffect(() => { if (result && revealed === 1) kick(); }, [result, revealed, kick]);

  const routesData = result ? result.routes : data?.routes;
  const doneNow = !!result && revealed >= (result.results?.length || 0);
  useEffect(() => {
    if (!routesData) { setRouteCount(0); return undefined; }
    if (!result || reduced) { setRouteCount(4); return undefined; }
    if (!doneNow) { setRouteCount(0); return undefined; }
    let i = 0;
    const t = setInterval(() => { i += 1; setRouteCount(i); if (i >= 4) clearInterval(t); }, ROUTE_STAGGER);
    return () => clearInterval(t);
  }, [routesData, result, reduced, doneNow]);

  const ship = async (force) => {
    setShipping(true); setError(null); setLastForce(!!force); setConfirmResend(false);
    if (!reduced) kick();
    snap.current = Object.fromEntries((data?.requests || []).map((r) => [r.requestKey, r]));
    clearInterval(timer.current);
    try {
      const r = await call('shipNow', { issueKey, force: !!force, exclude: [...held] });
      const n = r.results?.length || 0;
      setResult(r); setRouteCount(0);
      if (reduced) setRevealed(n);
      else {
        setRevealed(0);
        let i = 0;
        timer.current = setInterval(() => { i += 1; setRevealed(i); if (i >= n) clearInterval(timer.current); }, STAGGER);
      }
      setHeld(new Set());
      const d = await call('getIssueDemand', { issueKey }).catch(() => null);
      if (d) setData(d);
    } catch (e) { setError(errInfo(e, 'Shipping failed. Nothing was lost; try again.')); }
    setShipping(false);
  };

  const openSetup = async () => { setSetupNote((await openSetupPage()) ? '' : 'Set up from the Shipped project page'); };
  const toggleHold = (k) => setHeld((h) => { const x = new Set(h); x.has(k) ? x.delete(k) : x.add(k); return x; });
  if (error && !data) return <main className="panel label"><Row1 issueKey={issueKey} /><div className="r"><ErrorState err={error} onRetry={() => issueKey && load(issueKey)} /></div></main>;
  if (!data) return (
    <main className="panel label" aria-busy="true" aria-label="Loading customers">
      <Row1 issueKey={issueKey} />
      <div className="r"><Zone cap="To"><div className="sk big" /></Zone></div>
      <div className="r r3"><Zone cap="Contents"><div className="sk line" /><div className="sk line short" /></Zone><Zone cap="Weight"><div className="sk line" /></Zone></div>
      <div className="r"><Zone cap="Recipients" className="rcp"><div className="sk-rows" aria-hidden="true">{[0, 1, 2, 3].map((i) => <div key={i} className="sk-row"><span className="sk w-k" /><span className="sk w-n" /><span className="sk w-d" /><span className="sk w-s" /></div>)}</div><p className="sr" role="status">Loading customers…</p></Zone></div>
    </main>
  );

  const total = data.count ?? data.requests.length;
  const canHold = !data.shipped && !result;
  const heldNow = canHold ? data.requests.filter((r) => !r.optedOut && held.has(r.requestKey)).length : 0;
  const optedN = data.requests.filter((r) => r.optedOut).length;
  const n = canHold ? total - optedN - heldNow : total;
  const remaining = data.shipped ? Math.max(0, data.requests.filter((r) => !r.optedOut).length - (data.shipped.customersNotified || 0)) : 0;
  const shippedInfo = data.shipped;
  const results = result?.results || [];
  const rows = result ? results.map((r) => ({ ...(snap.current[r.requestKey] || {}), ...r })) : data.requests;
  const idxOf = Object.fromEntries(results.map((r, i) => [r.requestKey, i]));
  const done = !!result && revealed >= results.length;
  const nothingToSend = result?.status === 'skipped' && result?.reason === 'nothing-to-send';
  const sentTotal = results.filter((r) => r.status === 'sent').length;
  const failedTotal = results.filter((r) => r.status === 'failed').length;
  const skippedTotal = results.length - sentTotal - failedTotal;
  const heldTotal = results.filter((r) => r.status === 'skipped' && !(snap.current[r.requestKey]?.optedOut || /opted out/i.test(r.error || ''))).length;
  const delivered = results.slice(0, revealed).filter((r) => r.status === 'sent').length;
  const phase = result ? 'result' : shipping ? 'transit' : 'ready';
  const showOldStamp = shippedInfo && !result;
  const dates = data.requests.map((r) => r.requestedOn).filter(Boolean).sort();
  const noun = n === 1 ? 'CUSTOMER' : 'CUSTOMERS';
  const toText = shipping && !result ? `${n} IN TRANSIT` : `${n} ${noun}`;
  const toSize = Math.min(30, 94 / (toText.length * 0.46));
  const empty = total === 0 && !result;
  const reactions = data.reactions || [];
  const accts = data.accounts || [];
  const indiv = data.individuals || 0;
  const acctLine = accts.length > 0
    ? `Across ${accts.length} ${accts.length === 1 ? 'account' : 'accounts'}${indiv > 0 ? ` plus ${indiv} ${indiv === 1 ? 'individual' : 'individuals'}` : ''}`
    : '';
  const heldLine = canHold && (heldNow > 0 || optedN > 0)
    ? [heldNow > 0 && `${heldNow} held back`, optedN > 0 && `${optedN} opted out`].filter(Boolean).join(', ') : '';
  const showRoutes = !!routesData && (!result || done);
  const demo = !!(data.demo || preview?.demo || result?.demo);

  return (
    <main className={`panel label ${showOldStamp ? 'is-shipped' : ''} ${slam ? 'slam' : ''}`}>
      {(demo || data.setupNeeded) && <Ribbon setupNeeded={!!data.setupNeeded} onSetup={openSetup} />}
      {setupNote && <p className="ribbon-note" role="status">{setupNote}</p>}
      <Row1 issueKey={issueKey} />

      <div className="mid">
        <div className="r r2">
          <Zone cap="To" className="to">
            {result ? (
              <p className="to-v" aria-hidden="true">
                <span className="to-n t">{delivered}</span>
                <span className="to-of">/ {results.length} Delivered</span>
              </p>
            ) : (
              <p className="to-v" style={{ fontSize: `${toSize}cqw` }}>{toText}</p>
            )}
            {acctLine && <p className="to-acc">{acctLine}</p>}
            {heldLine && <p className="to-acc to-held">{heldLine}</p>}
          </Zone>
        </div>

        <div className="r r3">
          <Zone cap="Contents"><p className="contents">{data.summary}</p></Zone>
          <Zone cap="Weight" className="wt">
            <span className="wt-v">{total}<small>{total === 1 ? 'request' : 'requests'}</small></span>
            {dates[0] && <span className="wt-s">since {fmtDay(dates[0])}</span>}
          </Zone>
        </div>

        <div className="r r4">
          <Zone cap="Tracking" className="trk">
            <div className="barcode" aria-hidden="true" />
            <span className="tno">SHP-{issueKey || '…'}</span>
          </Zone>
        </div>
        {showOldStamp && (
          <div className="big-stamp" aria-hidden="true"><span className="rubber ok">Delivered<br /><small>{fmtDay(shippedInfo.shippedAt)}</small></span></div>
        )}
      </div>

      <p className="sr" role="status" aria-live="polite">
        {done ? `${sentTotal} delivered, ${failedTotal} returned${skippedTotal ? `, ${skippedTotal} held back` : ''}.` : ''}
      </p>

      {preview && !result && !empty && (
        <div className="r">
          <Zone cap={`Message preview · to ${preview.customerName || 'customer'}`} className="msg" aria-label="Message preview">
            <Typed text={preview.message} />
          </Zone>
        </div>
      )}

      {empty ? (
        <div className="r"><Zone cap="Recipients">
          <div className="state">
            <div className="rubber state-stamp ghost" style={{ '--r': '-2deg' }}>No parcels</div>
            <p className="state-t">No customers linked yet</p>
            <p className="state-m">Nobody has asked for this yet. Link customer requests to this issue, or ask the Scout agent in Rovo to group them. Shipping then tells everyone who asked.</p>
          </div>
        </Zone></div>
      ) : (
        <div className="r">
          <Zone cap="Recipients" className="rcp">
            <div className="tbl" role="table" aria-label="Customers who asked">
              <div className="tr th" role="row">
                <span role="columnheader">Key</span><span role="columnheader">Name</span><span role="columnheader">Date</span><span role="columnheader">Status</span>
              </div>
              {rows.map((r) => {
                const i = idxOf[r.requestKey];
                const stamped = result && i !== undefined && i < revealed;
                const isHeld = canHold && !r.optedOut && held.has(r.requestKey);
                const rs = stamped ? reasonFor(r, r.optedOut || /opted out/i.test(r.error || '')) : null;
                return (
                  <div className={`tr ${isHeld ? 'held' : ''} ${r.optedOut ? 'out' : ''}`} role="row" key={r.requestKey}>
                    <span className="k" role="cell">{r.requestKey}</span>
                    <span className="nm" role="cell">
                      <span>{r.customerName}</span>
                      {r.daysWaited != null && <span className="wd">Waited {r.daysWaited} {r.daysWaited === 1 ? 'day' : 'days'}</span>}
                      {stamped && rs && <em className={`why ${rs.bad ? '' : 'neutral'}`}>{rs.text}</em>}
                    </span>
                    <span className="d" role="cell">{r.requestedOn ? fmtDay(r.requestedOn) : ''}</span>
                    <span className="st" role="cell">
                      {canHold && r.optedOut
                        ? <span className="slot"><span className="rubber dashed" style={{ '--r': '-2deg' }}>Opted out</span></span>
                        : canHold && !shipping
                          ? <label className="hb"><input type="checkbox" checked={isHeld} onChange={() => toggleHold(r.requestKey)} aria-label={`Hold back ${r.customerName}`} /><i aria-hidden="true" />Hold</label>
                          : <Slot phase={result ? (stamped ? 'result' : 'transit') : phase} status={stamped ? r.status : (r.optedOut && !result ? 'skipped' : null)} optedOut={r.optedOut} error={stamped ? r.error : ''} />}
                    </span>
                  </div>
                );
              })}
            </div>
          </Zone>
        </div>
      )}

      {showRoutes && (
        <div className="r">
          <Zone cap="Routes" className="rts"><Routes routes={routesData} shownCount={routeCount} /></Zone>
        </div>
      )}

      {reactions.length > 0 && (
        <div className="r">
          <Zone cap="Replies received" className="rpl">
            <ul className="notes">
              {reactions.map((x, i) => (
                <li key={i}>
                  <p className="note">{x.text}</p>
                  <p className="by"><b>{x.customer}</b> · <time dateTime={x.at}>{relDay(x.at)}</time></p>
                </li>
              ))}
            </ul>
          </Zone>
        </div>
      )}

      {!empty && (
        <>
          <div className="tear" aria-hidden="true"><span>✂</span></div>
          <div className="act">
            {error && (
              <div className="err" role="alert">
                <span className="micro code">{error.code}</span>
                <span>{error.denied ? "You don't have permission to ship this issue." : error.message}</span>
                {!error.denied && <button className="btn" disabled={shipping} onClick={() => ship(lastForce)}>Retry</button>}
              </div>
            )}

            {data.ready && !shippedInfo && !result && !shipping && n > 0 && (
              <p className="ready" role="status"><span className="rubber ok" style={{ '--r': '-2deg' }}>Ready to ship</span><span>Done in Jira. Waiting for you to send.</span></p>
            )}
            {!shippedInfo && !result && !shipping && (n > 0
              ? <HoldToShip n={n} onShip={() => ship(false)} reduced={reduced} />
              : <p className="nothing" role="status">Nothing to send. Untick Hold on at least one customer to ship.</p>)}
            {showOldStamp && !shipping && remaining > 0 && <HoldToShip n={remaining} remaining onShip={() => ship(true)} reduced={reduced} />}

            {shipping && (
              <div className="transit" role="status">
                <span className="micro">In transit</span>
                <p className="transit-m">Sending to {n} {n === 1 ? 'customer' : 'customers'}. Keep this panel open.</p>
              </div>
            )}

            {showOldStamp && !shipping && (
              <div className="shipped" role="status">
                {!confirmResend
                  ? <button className="linkbtn" onClick={() => setConfirmResend(true)}>Shipped {fmtDay(shippedInfo.shippedAt)}. Resend to everyone</button>
                  : <span className="confirm"><span className="confirm-q">Send again to everyone?</span>
                      <button className="btn" onClick={() => setConfirmResend(false)}>Cancel</button>
                      <button className="btn" disabled={shipping} onClick={() => ship(true)}>Resend to everyone</button></span>}
              </div>
            )}

            {nothingToSend && !shipping && <p className="nothing" role="status">Everyone who asked has already been told.</p>}

            {done && !nothingToSend && (
              <section className={`summary on-dark ${failedTotal ? 'partial' : 'ok'}`} aria-label="Delivery summary">
                <p className="sum-t">
                  <span className="g">{sentTotal} DELIVERED</span>{failedTotal > 0 && <> · <span className="r">{failedTotal} RETURNED</span></>}
                  {heldTotal > 0 && <> · <span>{heldTotal} HELD</span></>}{skippedTotal - heldTotal > 0 && <> · <span>{skippedTotal - heldTotal} OPTED OUT</span></>}
                </p>
                <p className="sum-s">{failedTotal > 0 ? `Partial delivery. ${failedTotal === 1 ? 'The returned message was' : 'Returned messages were'} not received; retry sends only those.` : heldTotal > 0 ? `${heldTotal} held back ${heldTotal === 1 ? 'customer was' : 'customers were'} not sent anything yet.` : 'Everyone on this list was told.'}</p>
                <div className="sum-a">
                  {failedTotal > 0
                    ? <button className="btn primary" disabled={shipping} onClick={() => ship(true)}>Retry the {failedTotal} returned</button>
                    : heldTotal > 0
                      ? <button className="btn primary" disabled={shipping} onClick={() => ship(true)}>Ship to the remaining {heldTotal}</button>
                    : !confirmResend
                      ? <button className="linkbtn" onClick={() => setConfirmResend(true)}>Resend to everyone</button>
                      : <span className="confirm"><span className="confirm-q">Send again to everyone?</span>
                          <button className="btn" onClick={() => setConfirmResend(false)}>Cancel</button>
                          <button className="btn primary" disabled={shipping} onClick={() => ship(true)}>Resend to everyone</button></span>}
                </div>
              </section>
            )}
          </div>
        </>
      )}
      {result && results.length === 0 && !nothingToSend && <p className="nothing">Nothing was sent.</p>}
    </main>
  );
}
