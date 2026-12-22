import React, { useCallback, useEffect, useRef, useState } from 'react';
import { call } from './bridge.js';
import { errInfo } from './errors.js';
import Ribbon from './Ribbon.jsx';
import Declaration from './Declaration.jsx';

const STATUS = { todo: 'Waiting', inprogress: 'Boarding', shipped: 'Departed' };
const TIME = { todo: 'TBA', inprogress: 'NOW', shipped: 'SHIPPED' };
const PLAIN = { todo: 'Not started', inprogress: 'In progress', shipped: 'Shipped' };
const TABS = [
  { k: 'all', label: 'All' },
  { k: 'todo', label: 'Platform 1 · Waiting' },
  { k: 'inprogress', label: 'Platform 2 · Boarding' },
  { k: 'shipped', label: 'Platform 3 · Departed' },
];
const fmt = (d) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const SEGS = 10;

// One split-flap character: top flap falls away, bottom flap drops in (CSS 3D, ~600ms).
function Flap({ ch, delay = 0, blank = false }) {
  const c = blank || ch === ' ' ? '' : ch;
  const face = <span className="ch">{c}</span>;
  const [settled, setSettled] = useState(blank);
  useEffect(() => {
    if (blank) return undefined;
    const t = setTimeout(() => setSettled(true), delay + 700);
    return () => clearTimeout(t);
  }, [blank, delay]);
  return (
    <span className={`flap ${blank ? 'static' : ''} ${settled ? 'settled' : ''}`} style={{ '--dl': `${delay}ms` }} aria-hidden="true">
      <span className="h t new">{face}</span>
      <span className="h b base"><span className="ch" /></span>
      {!blank && <span className="h t fall"><span className="ch" /></span>}
      {!blank && <span className="h b drop">{face}</span>}
    </span>
  );
}

function Passengers({ n, width, row }) {
  const s = String(n).padStart(width, ' ');
  return (
    <span className="pax" role="img" aria-label={`${n} ${n === 1 ? 'customer' : 'customers'}`}>
      {[...s].map((ch, i) => <Flap key={`${i}${ch}`} ch={ch} delay={row * 140 + i * 90} />)}
    </span>
  );
}

function Segments({ n, max, status }) {
  const lit = n > 0 ? Math.max(1, Math.round((n / max) * SEGS)) : 0;
  return (
    <span className={`segs ${status}`} role="img" aria-label={`Demand ${lit} of ${SEGS}`}>
      {Array.from({ length: SEGS }, (_, i) => <i key={i} className={i < lit ? 'on' : ''} style={{ '--k': i }} />)}
    </span>
  );
}

function Clock() {
  const hm = () => { const d = new Date(); return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'); };
  const [t, setT] = useState(hm);
  useEffect(() => { const id = setInterval(() => setT(hm()), 1000); return () => clearInterval(id); }, []);
  return (
    <div className="clock" role="timer" aria-label={`Current time ${t}`}>
      {[...t].map((ch, i) => (ch === ':' ? <b key={i} className="colon" aria-hidden="true">:</b> : <Flap key={`${i}${ch}`} ch={ch} />))}
    </div>
  );
}

const numTxt = (v) => (v == null ? '—' : String(v));
function Metric({ label, value, unit, row }) {
  const txt = numTxt(value);
  return (
    <div className="metric">
      <dt className="micro">{label}</dt>
      <dd>
        <span className="pax" role="img" aria-label={`${txt}${unit && value != null ? ' ' + unit.toLowerCase() : ''}`}>
          {[...txt].map((ch, i) => <Flap key={`${txt}${i}`} ch={ch} delay={row * 120 + i * 90} />)}
        </span>
        {unit && <span className="micro unit" aria-hidden="true">{unit}</span>}
      </dd>
    </div>
  );
}

function Metrics({ m, onSettings, settingsRef }) {
  const rate = m.loopClosedRate == null ? null : `${Math.round(m.loopClosedRate * 100)}%`;
  return (
    <div className="metrics">
      <dl>
        <Metric label="Loop closed" value={rate} row={0} />
        <Metric label="Waiting" value={m.customersWaiting} row={1} />
        <Metric label="Avg wait" value={m.avgDaysWaiting} unit="DAYS" row={2} />
        <Metric label="Longest" value={m.longestWaitDays} unit="DAYS" row={3} />
      </dl>
      {onSettings && <button type="button" ref={settingsRef} className="linkbtn ctl-b" onClick={onSettings}>Open settings</button>}
    </div>
  );
}

/* Static ticker: one item at a time. Advances every 6s, pauses on hover or focus, and never moves under reduced motion (click to step). */
function Ticker({ items }) {
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  const n = items.length;
  useEffect(() => { if (i >= n) setI(0); }, [n, i]);
  useEffect(() => {
    if (n < 2 || hold || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [n, hold]);
  const text = n ? items[Math.min(i, n - 1)] : 'No new arrivals. All customer requests are linked.';
  return (
    <button type="button" className="ticker" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}
      onClick={() => n > 1 && setI((x) => (x + 1) % n)} aria-label={n > 1 ? `${text}. Show next arrival` : text}>
      <span className="tick-i" key={`${i}-${text}`}>{text}</span>
      {n > 1 && <span className="tick-n" aria-hidden="true">{Math.min(i, n - 1) + 1} / {n}</span>}
    </button>
  );
}

function Strip({ unlinked, metrics, onSettings, settingsRef }) {
  const items = (unlinked || []).map((r) => `New arrival · ${r.requestKey} · ${r.summary}`);
  return (
    <header className="strip on-dark">
      <div className="strip-t">
        <h1>Departures</h1>
        <p className="micro">One Done in Jira. Every team told.</p>
      </div>
      <Ticker items={items} />
      <Clock />
      {metrics && <Metrics m={metrics} onSettings={onSettings} settingsRef={settingsRef} />}
    </header>
  );
}

const ColHead = () => (
  <div className="cols row" aria-hidden="true">
    <span className="c-time">Time</span><span>Flight</span><span>Destination</span><span>Customers</span><span className="c-acc">Accounts</span><span className="c-dem">Demand</span><span>Status</span>
  </div>
);

const SkelRow = ({ idle }) => (
  <li className={`skel row ${idle ? 'idle' : ''}`} aria-hidden="true">
    <span className="sk w1 c-time" /><span className="sk w1" /><span className="sk w2" />
    <span className="pax"><Flap blank /><Flap blank /></span>
    <span className="sk w1 c-acc" /><span className="sk w3 c-dem" /><span className="sk w4" />
  </li>
);

function Sign({ title, children, code, retry, bad }) {
  return (
    <div className={`sign ${bad ? 'bad' : ''}`} role={bad ? 'alert' : 'status'}>
      <p className="sign-t">{title}</p>
      {children}
      {code && <p className="micro sign-c">{code}</p>}
      {retry}
    </div>
  );
}

function Tabs({ filter, setFilter, waiting, counts }) {
  const refs = useRef([]);
  const onKey = (e) => {
    const i = TABS.findIndex((t) => t.k === filter);
    let n = null;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = TABS.length - 1;
    if (n == null) return;
    e.preventDefault();
    setFilter(TABS[n].k);
    refs.current[n]?.focus();
  };
  return (
    <div className="tabbar">
      <div className="tabs" role="tablist" aria-label="Platforms" onKeyDown={onKey}>
        {TABS.map((t, i) => (
          <button key={t.k} ref={(el) => (refs.current[i] = el)} role="tab" id={`tab-${t.k}`} className="tab"
            aria-selected={filter === t.k} aria-controls="board-panel" tabIndex={filter === t.k ? 0 : -1}
            onClick={() => setFilter(t.k)}>
            {t.label}<span className="tc"> {counts[t.k]}</span>
          </button>
        ))}
      </div>
      <p className="waiting"><b>{waiting}</b> {waiting === 1 ? 'customer' : 'customers'} waiting for features</p>
    </div>
  );
}


const CONF = { high: 'High', medium: 'Medium' };

function Slip({ r, st, busy, onLink, onNo }) {
  const sg = r.suggestion;
  const to = `${sg.featureKey} ${sg.featureSummary || ''}`.trim();
  const terms = sg.matchedTerms || [];
  const routed = st?.state === 'routed';
  return (
    <div className={`slip ${routed ? 'routed' : ''}`} aria-label={`Suggested route for ${r.requestKey}`}>
      <p className="slip-to"><span aria-hidden="true">→ </span>{to}</p>
      <div className="slip-meta">
        <span className={`rubber slip-conf ${sg.confidence === 'high' ? 'ok' : ''}`} style={{ '--r': '-2deg' }}>{CONF[sg.confidence] || sg.confidence}<span className="sr"> confidence</span></span>
        {terms.length > 0 && (
          <p className="slip-tags"><span>Matched terms:</span>{terms.map((t, i) => <span key={t} className="tg">{t}{i < terms.length - 1 && <span className="sr"> · </span>}</span>)}</p>
        )}
      </div>
      {routed ? (
        <p className="slip-done"><span className="rubber ok routed-stamp stamp-a" style={{ '--r': '-2deg' }}>Routed</span></p>
      ) : (
        <div className="slip-act">
          <button type="button" className="btn" disabled={busy} onClick={onLink} aria-label={`Link ${r.requestKey} to ${sg.featureKey}`}>{st?.state === 'busy' ? 'Linking…' : `Link to ${sg.featureKey}`}</button>
          <button type="button" className="linkbtn" disabled={busy} onClick={onNo} aria-label={`Not ${sg.featureKey} for ${r.requestKey}`}>Not this one</button>
        </div>
      )}
      {st?.error && <p className="slip-err" role="alert">{st.error}</p>}
    </div>
  );
}

function Mail({ unlinked, slips, busyAll, rackErr, note, confirmAll, highCount, sugCount, onLink, onNo, onAskAll, onCancelAll, onAll }) {
  const askRef = useRef(null);
  return (
    <section className="mail" aria-labelledby="mail-h">
      <div className="rack">
        <div className="rail on-dark">
          <h2 id="mail-h">Unsorted mail · {unlinked.length}</h2>
          <p className="rail-sub">Customer requests not linked to a feature yet.</p>
          {sugCount > 0 && (
            <div className="routes-bar">
              {confirmAll ? (
                <>
                  <span role="alertdialog" aria-label="Confirm linking">Link {highCount} {highCount === 1 ? 'request' : 'requests'} to the suggested {highCount === 1 ? 'feature' : 'features'}?</span>
                  <button type="button" className="btn primary" disabled={busyAll} onClick={onAll} autoFocus>{busyAll ? 'Linking…' : `Yes, link ${highCount}`}</button>
                  <button type="button" className="btn" disabled={busyAll} onClick={onCancelAll}>Cancel</button>
                </>
              ) : (
                <>
                  <span>{sugCount} suggested {sugCount === 1 ? 'link' : 'links'}</span>
                  <button type="button" ref={askRef} className="btn primary" disabled={highCount === 0 || busyAll} onClick={onAskAll}
                    title={highCount === 0 ? 'No high-confidence suggestions to link' : undefined}>Link {highCount} high-confidence</button>
                </>
              )}
            </div>
          )}
          <p className="hang"><span>Ask Shipped Scout in Rovo to sort these</span></p>
        </div>
        {rackErr && <p className="rack-err" role="alert">{rackErr}</p>}
        <p className="sr" role="status" aria-live="polite">{note}</p>
        {unlinked.length === 0 ? (
          <div className="slots empty">
            {[0, 1, 2, 3].map((i) => <div key={i} className="slot" aria-hidden="true" />)}
            <p className="allsorted">All mail sorted<small>Every customer request is linked to a feature.</small></p>
          </div>
        ) : (
          <ul className="slots">
            {unlinked.map((r, i) => (
              <li key={r.requestKey} className="sw">
                <div className="slot" style={{ '--t': `${[-1.2, 0.8, -0.5, 1.1][i % 4]}deg` }}>
                  <div className="env">
                    <span className="esum">{r.summary}</span>
                    <span className="eto">{r.customerName}<small> · {fmt(r.createdAt)}</small></span>
                  </div>
                  <span className="brass">{r.requestKey}</span>
                </div>
                {r.suggestion && <Slip r={r} st={slips[r.requestKey]} busy={busyAll || slips[r.requestKey]?.state === 'busy'} onLink={() => onLink(r)} onNo={() => onNo(r)} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(() => new Set());
  const [setup, setSetup] = useState(null);
  const [editing, setEditing] = useState(false);
  const setBtn = useRef(null);
  const [slips, setSlips] = useState({});
  const [busyAll, setBusyAll] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [rackErr, setRackErr] = useState('');
  const [note, setNote] = useState('');
  const timers = useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const load = useCallback(async () => {
    setError(null); setData(null); setSetup(null); setEditing(false); setSlips({}); setConfirmAll(false); setRackErr('');
    try {
      setData(await call('getDemandBoard'));
    } catch (e) { setError(errInfo(e, 'Could not load the demand board.')); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const openSettings = async () => {
    try { setSetup(await call('getSetup')); } catch { /* keep any earlier setup */ }
    setEditing(true);
  };
  const closeSettings = () => { setEditing(false); setTimeout(() => setBtn.current?.focus(), 0); };
  useEffect(() => {
    if (!editing) return;
    const k = (e) => e.key === 'Escape' && closeSettings();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [editing]);

  const markRouted = (pairs) => {
    setData((d) => {
      if (!d) return d;
      const add = {};
      pairs.forEach((p) => { add[p.featureKey] = (add[p.featureKey] || 0) + 1; });
      const waitingAdd = d.features.reduce((n, f) => n + (add[f.issueKey] && f.status !== 'shipped' ? add[f.issueKey] : 0), 0);
      return { ...d, features: d.features.map((f) => (add[f.issueKey] ? { ...f, customers: f.customers + add[f.issueKey] } : f)),
        metrics: d.metrics ? { ...d.metrics, customersWaiting: (d.metrics.customersWaiting || 0) + waitingAdd } : d.metrics };
    });
    setSlips((m) => { const n = { ...m }; pairs.forEach((p) => { n[p.requestKey] = { state: 'routed' }; }); return n; });
    const keys = pairs.map((p) => p.requestKey);
    timers.current.push(setTimeout(() => setData((d) => (d ? { ...d, unlinked: d.unlinked.filter((r) => !keys.includes(r.requestKey)) } : d)), 1500));
  };
  const linkOne = async (r) => {
    const sg = r.suggestion;
    setSlips((m) => ({ ...m, [r.requestKey]: { state: 'busy' } }));
    try {
      const res = await call('linkRequest', { requestKey: r.requestKey, featureKey: sg.featureKey });
      if (res && res.ok === false) throw new Error(res.error || 'Could not link this request.');
      markRouted([{ requestKey: r.requestKey, featureKey: sg.featureKey }]);
      setNote(`Routed ${r.requestKey} to ${sg.featureKey}.`);
    } catch (e) {
      const x = errInfo(e, 'Could not link this request.');
      setSlips((m) => ({ ...m, [r.requestKey]: { state: 'error', error: x.denied ? `You don't have permission to link requests. ${x.code}` : x.message } }));
      setNote(`Could not route ${r.requestKey}.`);
    }
  };
  const dismissOne = async (r) => {
    const fk = r.suggestion.featureKey;
    setSlips((m) => ({ ...m, [r.requestKey]: { state: 'busy' } }));
    try {
      const res = await call('dismissSuggestion', { requestKey: r.requestKey, featureKey: fk });
      if (res && res.ok === false) throw new Error(res.error || 'Could not dismiss this suggestion.');
      setData((d) => (d ? { ...d, unlinked: d.unlinked.map((x) => (x.requestKey === r.requestKey ? { ...x, suggestion: null } : x)) } : d));
      setSlips((m) => { const n = { ...m }; delete n[r.requestKey]; return n; });
      setNote(`Suggestion for ${r.requestKey} dismissed.`);
    } catch (e) {
      const x = errInfo(e, 'Could not dismiss this suggestion.');
      setSlips((m) => ({ ...m, [r.requestKey]: { state: 'error', error: x.message } }));
    }
  };
  const routeAll = async () => {
    const pairs = (data?.unlinked || []).filter((r) => r.suggestion?.confidence === 'high' && slips[r.requestKey]?.state !== 'routed')
      .map((r) => ({ requestKey: r.requestKey, featureKey: r.suggestion.featureKey }));
    setBusyAll(true); setRackErr('');
    try {
      const res = await call('linkAllSuggested', { pairs });
      const failed = res?.failed || [];
      const bad = new Set(failed.map((f) => f.requestKey));
      const ok = pairs.filter((p) => !bad.has(p.requestKey));
      if (ok.length) markRouted(ok);
      if (failed.length) {
        setSlips((m) => { const n = { ...m }; failed.forEach((f) => { n[f.requestKey] = { state: 'error', error: f.error || 'Could not link this request.' }; }); return n; });
        setRackErr(`${failed.length} could not be linked. ${failed[0].error || ''}`.trim());
      }
      setNote(`Routed ${ok.length} ${ok.length === 1 ? 'request' : 'requests'}${failed.length ? `, ${failed.length} failed` : ''}.`);
      setConfirmAll(false);
    } catch (e) {
      const x = errInfo(e, 'Could not route these requests.');
      setRackErr(x.denied ? `You don't have permission to link requests. ${x.code}` : x.message);
      setConfirmAll(false);
    }
    setBusyAll(false);
  };
  const toggle = (k) => setOpen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  if (error) return (
    <main className="page" aria-live="polite">
      <Strip />
      <section className="board on-dark">
        <Sign bad title={error.denied ? 'Gate closed · No access' : 'Cancelled · Board unavailable'} code={error.code}
          retry={!error.denied && <button className="btn primary" onClick={load}>Retry</button>}>
          <p className="sign-m">{error.denied ? "You don't have permission to view this project's demand board." : error.message}</p>
        </Sign>
      </section>
    </main>
  );

  if (!data) return (
    <main className="page" aria-busy="true">
      <Strip />
      <section className="board on-dark" aria-busy="true">
        <ColHead />
        <ol className="rows">{[0, 1, 2, 3, 4].map((i) => <SkelRow key={i} />)}</ol>
        <p className="sr" role="status">Loading the demand board…</p>
      </section>
    </main>
  );

  const unlinked = data.unlinked || [];
  const sugCount = unlinked.filter((r) => r.suggestion && slips[r.requestKey]?.state !== 'routed').length;
  const highCount = unlinked.filter((r) => r.suggestion?.confidence === 'high' && slips[r.requestKey]?.state !== 'routed').length;
  const features = [...data.features].sort((a, b) => b.customers - a.customers);
  const shown = features.filter((f) => filter === 'all' || f.status === filter);
  const max = Math.max(1, ...features.map((f) => f.customers));
  const width = Math.max(2, ...features.map((f) => String(f.customers).length));
  const waiting = features.filter((f) => f.status !== 'shipped').reduce((s, f) => s + f.customers, 0);
  const counts = { all: features.length, todo: 0, inprogress: 0, shipped: 0 };
  features.forEach((f) => { if (counts[f.status] != null) counts[f.status]++; });

  return (
    <main className="page">
      {(data.demo || data.setupNeeded) && <Ribbon setupNeeded={!!data.setupNeeded} onSetup={openSettings} />}
      <Strip unlinked={unlinked} metrics={data.metrics} onSettings={openSettings} settingsRef={setBtn} />

      <section className="board on-dark" aria-label="Departures board">
        {features.length === 0 ? (
          <>
            <ColHead />
            <ol className="rows">{[0, 1, 2].map((i) => <SkelRow key={i} idle />)}</ol>
            <Sign title="No departures scheduled"><p className="sign-m">Nothing is linked yet. Link customer requests to Jira features, or ask Shipped Scout in Rovo to do it, and the most wanted features show up here.</p></Sign>
          </>
        ) : (
          <>
            <Tabs filter={filter} setFilter={setFilter} waiting={waiting} counts={counts} />
            <div role="tabpanel" id="board-panel" aria-labelledby={`tab-${filter}`}>
              <ColHead />
              <ol className="rows">
                {shown.map((f, i) => {
                  const isOpen = open.has(f.issueKey);
                  const pid = `man-${f.issueKey}`;
                  return (
                    <li key={f.issueKey} className={`fl ${isOpen ? 'open' : ''}`} style={{ '--i': i }}>
                      <button type="button" className="row" aria-expanded={isOpen} aria-controls={pid} onClick={() => toggle(f.issueKey)}>
                        <span className="c-time time">{TIME[f.status] || ''}</span>
                        <span className="key">{f.issueKey}</span>
                        <span className="dest">{f.summary}</span>
                        <span className="cell pc"><Passengers n={f.customers} width={width} row={i} /></span>
                        <span className="acc c-acc">{f.accounts ?? 0}</span>
                        <span className="cell dc c-dem"><Segments n={f.customers} max={max} status={f.status} /></span>
                        <span className={`status ${f.status}`}><span className="status-l"><i aria-hidden="true" />{STATUS[f.status] || f.status}</span><small>{PLAIN[f.status]}</small></span>
                      </button>
                      <div className="manifest" id={pid} hidden={!isOpen}>
                        <p className="micro mh">Passenger manifest · customers who asked for {f.issueKey}</p>
                        {Array.isArray(f.passengers) && f.passengers.length > 0 && (
                          <ul className="names">{f.passengers.map((p, k) => <li key={`${p}-${k}`}>{p}</li>)}</ul>
                        )}
                        <p className="mf">
                          <span>{f.customers} {f.customers === 1 ? 'passenger' : 'passengers'}</span>
                          <span aria-hidden="true"> · </span>
                          <a href={f.url || `/browse/${f.issueKey}`} target="_top">Open {f.issueKey} in Jira</a>
                        </p>
                      </div>
                    </li>
                  );
                })}
                {shown.length === 0 && <li className="none">No features on this platform yet.</li>}
              </ol>
            </div>
          </>
        )}
      </section>

      <Mail unlinked={unlinked} slips={slips} busyAll={busyAll} rackErr={rackErr} note={note} confirmAll={confirmAll}
        highCount={highCount} sugCount={sugCount} onLink={linkOne} onNo={dismissOne}
        onAskAll={() => { setConfirmAll(true); setRackErr(''); }} onCancelAll={() => setConfirmAll(false)} onAll={routeAll} />
      {editing && setup && (
        <div className="scrim-form" role="dialog" aria-modal="true" onClick={closeSettings}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(760px, 100%)' }}>
            <Declaration mode={data.setupNeeded ? 'setup' : 'settings'} modal setup={setup} onSaved={load} onCancel={closeSettings} />
          </div>
        </div>
      )}
    </main>
  );
}
