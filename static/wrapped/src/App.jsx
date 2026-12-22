import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { call } from './bridge.js';
import Settings from './Settings.jsx';
import { errInfo } from './errors.js';
import Ribbon from './Ribbon.jsx';
import Declaration from './Declaration.jsx';

const SLIDE_MS = 5000;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function monthOptions() {
  const out = [], d = new Date(); d.setDate(1);
  for (let i = 0; i < 12; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}
const monthName = (m, long = true) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: long ? undefined : 'numeric' });

function useCountUp(target, run, ms = 1400) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) { setV(0); return; }
    if (reduced()) { setV(target); return; }
    let raf; const t0 = performance.now();
    const tick = (t) => { const k = Math.min(1, (t - t0) / ms); setV(Math.round(target * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    // rAF is paused while the page is hidden (background tab, off-screen Jira iframe): always land on the real value.
    const settle = setTimeout(() => { cancelAnimationFrame(raf); setV(target); }, ms + 150);
    return () => { cancelAnimationFrame(raf); clearTimeout(settle); };
  }, [target, run, ms]);
  return v;
}

/* Fit: sets font-size so the (ghost-measured) text spans its box. axis y = set vertically, reading upward. */
function Fit({ show, ghost, axis = 'x', lines = 1, capVh = 0.7, className = 'giant' }) {
  const box = useRef(null), vis = useRef(null), gh = useRef(null);
  const fit = useCallback(() => {
    const b = box.current, g = gh.current, v = vis.current; if (!b || !g || !v) return;
    const w = g.getBoundingClientRect().width || 1, cap = window.innerHeight * capVh;
    const s = axis === 'y' ? Math.min(100 * b.clientHeight / w, b.clientWidth / (0.9 * lines), cap) : Math.min(100 * b.clientWidth / w, cap);
    v.style.fontSize = Math.max(16, s) + 'px';
  }, [axis, lines, capVh]);
  useLayoutEffect(() => {
    fit();
    const ro = new ResizeObserver(fit); ro.observe(box.current);
    document.fonts?.ready.then(fit); document.fonts?.addEventListener?.('loadingdone', fit);
    return () => { ro.disconnect(); document.fonts?.removeEventListener?.('loadingdone', fit); };
  }, [fit, ghost]);
  return (
    <div className={`fit ${axis}`} ref={box}>
      <span ref={vis} className={className} aria-hidden="true">{show}</span>
      <span ref={gh} className={`${className} fit-ghost`} style={{ fontSize: 100 }} aria-hidden="true">{ghost}</span>
    </div>
  );
}
function FitCount({ n, on, ...p }) { const v = useCountUp(n, on); return <><Fit show={v} ghost={n} {...p} /><span className="sr">{n}</span></>; }

/* Masthead: letters distributed edge to edge across the 12 columns */
function Masthead({ text }) {
  const el = useRef(null);
  const fit = useCallback(() => {
    const h = el.current; if (!h) return;
    h.style.fontSize = '100px';
    const sum = Array.from(h.children).reduce((a, c) => a + c.getBoundingClientRect().width, 0) || 1;
    h.style.fontSize = Math.min(99 * h.clientWidth / sum, window.innerHeight * 0.36) + 'px';
  }, []);
  useLayoutEffect(() => {
    fit(); const ro = new ResizeObserver(fit); ro.observe(el.current);
    document.fonts?.ready.then(fit); document.fonts?.addEventListener?.('loadingdone', fit);
    return () => { ro.disconnect(); document.fonts?.removeEventListener?.('loadingdone', fit); };
  }, [fit, text]);
  return <h1 className="mast rise r2" ref={el} aria-label={text}>{[...text].map((c, i) => <span key={i} aria-hidden="true">{c}</span>)}</h1>;
}

function Reg({ className }) {
  return <svg className={`reg ${className}`} viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5.5" fill="none" stroke="currentColor" strokeWidth="1" /><path d="M10 0v20M0 10h20" stroke="currentColor" strokeWidth="1" /></svg>;
}

const TOC = ['Cover', 'Customers reached', 'Most wanted', 'The builders', 'Postcard'];

const initialsOf = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const pad2 = (n) => String(n).padStart(2, '0');

function Postmark({ label }) {
  return (
    <svg className="postmark" viewBox="0 0 120 120" aria-hidden="true">
      <defs><path id="pm-ring" d="M60,60 m-41,0 a41,41 0 1,1 82,0 a41,41 0 1,1 -82,0" /></defs>
      <circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="60" cy="60" r="30" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <text fontFamily="IBM Plex Mono, monospace" fontWeight="600" fontSize="10.5" letterSpacing="2.2" fill="currentColor"><textPath href="#pm-ring">SHIPPED · {label.toUpperCase()} · DELIVERED ·</textPath></text>
      <text x="60" y="66" textAnchor="middle" fontFamily="Big Shoulders Display, sans-serif" fontWeight="900" fontSize="22" fill="currentColor">OK</text>
    </svg>
  );
}

function Wave() {
  return <svg className="wave" viewBox="0 0 140 36" aria-hidden="true">{[6, 14, 22, 30].map((y) => <path key={y} d={`M0 ${y} q 8.75 -8 17.5 0 t 17.5 0 t 17.5 0 t 17.5 0 t 17.5 0 t 17.5 0 t 17.5 0 t 17.5 0`} fill="none" stroke="currentColor" strokeWidth="2" />)}</svg>;
}

export default function App() {
  const months = useMemo(monthOptions, []);
  const [month, setMonth] = useState(months[0]);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [copied, setCopied] = useState(null);
  const [setup, setSetup] = useState(null);
  const root = useRef(null);
  const [under, setUnder] = useState(-1);
  const lastIdx = useRef(0);
  const [wiping, setWiping] = useState(false);
  const [entered, setEntered] = useState(false);
  // first slide: never depends on animation; entrance class is added after mount
  useEffect(() => {
    const r = requestAnimationFrame(() => setEntered(true));
    const t = setTimeout(() => setEntered(true), 120); // rAF never fires in a hidden page
    return () => { cancelAnimationFrame(r); clearTimeout(t); };
  }, []);
  useEffect(() => {
    if (lastIdx.current === idx) return;
    setWiping(true);
    setUnder(lastIdx.current); lastIdx.current = idx;
    const t = setTimeout(() => setUnder(-1), 900);
    const w = setTimeout(() => setWiping(false), 1300); // never leave content waiting on an animation event
    return () => { clearTimeout(t); clearTimeout(w); };
  }, [idx]);

  const load = useCallback(async (m) => {
    setError(null); setData(null); setIdx(0);
    try { setData(await call('getWrapped', { month: m })); } catch (e) { setError(errInfo(e, 'Could not load your Wrapped.')); }
  }, []);
  const [declOpen, setDeclOpen] = useState(false);
  const loadSetup = useCallback(() => call('getSetup').then((st) => { if (st) setSetup(st); return st; }).catch(() => null), []);
  useEffect(() => { loadSetup(); }, [loadSetup]);
  useEffect(() => { load(month); }, [month, load]);
  const refreshSetup = useCallback(() => { setDeclOpen(false); loadSetup(); load(month); }, [loadSetup, load, month]);
  const openDecl = async () => { await loadSetup(); setDeclOpen(true); };
  useEffect(() => {
    if (!declOpen) return;
    const k = (e) => e.key === 'Escape' && setDeclOpen(false);
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [declOpen]);

  const empty = data && !data.featuresShipped;
  const total = empty ? 1 : 5;
  const next = useCallback(() => setIdx((i) => Math.min(total - 1, i + 1)), [total]);
  const prev = useCallback(() => setIdx((i) => Math.max(0, i - 1)), []);

  // auto-advance (off for reduced motion, while paused, or in the settings drawer)
  useEffect(() => {
    if (!data || empty || paused || drawer || reduced() || idx >= total - 1) return;
    const t = setTimeout(next, SLIDE_MS);
    return () => clearTimeout(t);
  }, [data, empty, paused, drawer, idx, total, next]);

  useEffect(() => {
    const onKey = (e) => {
      if (drawer || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); next(); }
      if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, drawer]);

  const share = async () => {
    try {
      const r = await call('getShareLink');
      const url = r.url || r.link;
      try { await navigator.clipboard.writeText(url); }
      catch { const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      setCopied({ ok: true, url });
    } catch (e) { const x = errInfo(e, 'Could not create a link'); setCopied({ ok: false, url: x.denied ? "You don't have permission to share this report. " + x.code : `Could not create the link: ${x.message} ${x.code}` }); }
    setTimeout(() => setCopied(null), 4000);
  };

  const stop = (e) => e.stopPropagation();
  const onStageClick = (e) => { const r = e.currentTarget.getBoundingClientRect(); (e.clientX - r.left < r.width / 3 ? prev : next)(); };

  const cls = (i) => `slide s${i} ${idx === i ? 'on' : ''} ${under === i ? 'under' : ''} ${idx === i && wiping ? 'wiping' : ''} ${idx === i && entered ? 'entered' : ''}`;
  const stampFs = (len) => `clamp(18px, min(${Math.max(2.2, 4.4 - len * 0.03).toFixed(2)}vw, ${Math.max(3.6, 7.2 - len * 0.05).toFixed(2)}vh), ${Math.round(Math.max(30, 60 - len * 0.35))}px)`;
  const yr = month.slice(0, 4);
  const trouble = error?.denied ? 'No clearance' : 'Lost in transit';
  const names = data?.customerNames || [];
  const builders = data?.builders || [];
  const bmax = Math.max(1, ...builders.map((b) => b.count));

  return (
    <div className={`wrapped theme-${error || !data || empty ? 'e' : idx}`} ref={root}>
      {data && !error && (data.demo || data.setupNeeded) && <Ribbon setupNeeded={!!data.setupNeeded} onSetup={openDecl} />}
      <div className="frame">
        <div className="gridlines" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <span key={i} />)}</div>
        <i className="crop tl" aria-hidden="true" /><i className="crop tr" aria-hidden="true" /><i className="crop bl" aria-hidden="true" /><i className="crop br" aria-hidden="true" />
        <Reg className="top" /><Reg className="bot" />
        <header className="runhead micro">
          <span className="rh-l">Finance route · Monthly recap</span>
          <div className="rh-r" onClick={stop}>
            <label className="picker"><span>Issue {+month.slice(5)} ·&nbsp;</span><span className="sr">Month</span>
              <select value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m, false)}</option>)}</select>
            </label>
            <span className="rh-btns">
              {!empty && data && !reduced() && <button className="ctl" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Resume autoplay' : 'Pause autoplay'}>{paused ? 'Play' : 'Pause'}</button>}
              <button className="ctl" onClick={() => setDrawer(true)} aria-label="Open settings">Settings</button>
            </span>
          </div>
        </header>
        <footer className="folio-row" aria-hidden="true">
          <span className="colorbar"><i style={{ background: 'var(--ink)' }} /><i style={{ background: 'var(--signal)' }} /><i style={{ background: 'var(--stamp)' }} /><i style={{ background: 'var(--customs)' }} /></span>
          <div className="bars">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={i < idx ? 'done' : i === idx ? 'cur' : ''}>
                <i key={i === idx ? `a${idx}${paused}` : 'x'} style={i === idx && !empty && !reduced() ? { animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused || drawer || idx >= total - 1 ? 'paused' : 'running' } : undefined} />
              </span>
            ))}
          </div>
          <span className="folio micro">{pad2(Math.min(idx + 1, total))} / {pad2(total)}</span>
        </footer>
      </div>

      <main className="stage" onAnimationEnd={(e) => { if (e.animationName === 'wipe') setWiping(false); }} onClick={data && !error ? onStageClick : undefined}>
        {error ? (
          <section className="slide s5 on" role="alert" onClick={stop}>
            <div className="empty-wrap">
              <div className="rubber bad void" style={{ '--r': '-3deg' }}>{trouble}</div>
              <h2 className="mid">{error.denied ? 'No access' : 'Wrapped hit a snag'}</h2>
              <p className="sub">{error.denied ? "You don't have permission to view this report. Ask a project admin for access." : error.message}</p>
              <p className="micro code">{error.code}</p>
              {!error.denied && <button className="btn primary" onClick={() => load(month)}>Retry</button>}
            </div>
          </section>
        ) : !data ? (
          <section className="slide s5 on" aria-busy="true">
            <div className="empty-wrap">
              <div className="void blank" aria-hidden="true">· · ·</div>
              <p className="micro" role="status">Unwrapping {monthName(month)}…</p>
              <div className="skl" aria-hidden="true"><i /><i /><i /></div>
            </div>
          </section>
        ) : empty ? (
          <section className="slide s5 on">
            <div className="empty-wrap">
              <div className="void" aria-hidden="true">Delivered<small>{monthName(month, false)}</small></div>
              <h1 className="huge e">Nothing shipped yet</h1>
              <p className="micro">Your first delivery goes here</p>
              <p className="sub">No features were shipped in {monthName(month)}. Ship a feature from its Jira issue and this recap fills up with the customers you reached, your top request and your builders. Looking for another month? Use the Issue picker at the top.</p>
            </div>
          </section>
        ) : (
          <>
            <section className={cls(0)} aria-hidden={idx !== 0}>
              <p className="micro kick rise r1">{setup?.settings?.companyName || data?.companyName || 'Startup'} Wrapped · Monthly recap · Limited edition</p>
              <p className="micro yr rise r1">{yr}</p>
              <Masthead text={monthName(month).toUpperCase()} />
              <p className="band rise r3">Shipped.</p>
              <p className="cap capt rise r4">{data.featuresShipped === 1 ? 'Feature' : 'Features'}<br />out the door</p>
              <ol className="toc micro rise r5">{TOC.map((t, i) => <li key={t}><span>{pad2(i + 1)}</span> {t}</li>)}</ol>
              <div className="cnt rise r4"><FitCount n={data.featuresShipped} on={idx === 0} capVh={0.5} /></div>
            </section>

            <section className={cls(1)} aria-hidden={idx !== 1}>
              <p className="micro kick rise r1">You reached</p>
              <div className="numw rise r2"><FitCount n={data.customersReached} on={idx === 1} capVh={0.72} /></div>
              <div className="capt">
                <p className="cap rise r3">Customers heard<br />“you asked, we built it”</p>
                {data.metrics?.avgDaysToClose != null && (
                  <p className="avg rise r4">Average <b>{data.metrics.avgDaysToClose}</b> {data.metrics.avgDaysToClose === 1 ? 'day' : 'days'} from ask to shipped</p>
                )}
                {data.accountsUnblocked > 0 && (
                  <p className="avg acc rise r4">Across <b>{data.accountsUnblocked}</b> {data.accountsUnblocked === 1 ? 'account' : 'accounts'}</p>
                )}
              </div>
              <div className="labels" aria-hidden="true">{names.slice(0, 18).map((n, i) => (
                <span key={n} className="addr" style={{ '--rot': `${[-3, 2, -1.5, 3.5, -2.5, 1][i % 6]}deg`, '--dx': `${[0, 16, 5, 24, 10, 20][i % 6]}%`, '--d': `${i * 70 + 250}ms` }}>
                  <span className="micro">To{i % 3 === 0 ? ' · Priority' : ''}</span>
                  <b>{n}</b>
                  <span className="mini-bc" />
                </span>))}</div>
            </section>

            <section className={cls(2)} aria-hidden={idx !== 2}>
              <p className="micro vcap rise r1">Most wanted · customers asked for it · {yr}</p>
              {data.topFeature ? (
                <>
                  <div className="numw rise r2"><FitCount n={data.topFeature.customers} on={idx === 2} capVh={0.6} /></div>
                  <div className="postage-wrap rise r3">
                    <div className="pstamp">
                      <div className="pin">
                        <span className="micro">Most wanted · {yr}</span>
                        <h2 style={{ '--fs': stampFs(data.topFeature.summary.length) }}>{data.topFeature.summary}</h2>
                        <span className="denom"><b>{data.topFeature.customers}</b><span className="micro">customers</span></span>
                      </div>
                    </div>
                  </div>
                </>
              ) : <h2 className="huge small nostand rise r2">No standout request this month</h2>}
            </section>

            <section className={cls(3)} aria-hidden={idx !== 3}>
              <div className="vtitle rise r1"><Fit show={<>The<br />Builders</>} ghost="BUILDERS" axis="y" lines={2} capVh={1} className="giant ttl" /><h2 className="sr">The builders</h2></div>
              <p className="micro kick rise r1">Page 4 · Crew manifest</p>
              {builders.length === 0 ? <p className="sub nob">No builders credited this month.</p> : (
                <table className="manifest rise r3">
                  <caption className="sr">Builders ranked by features shipped</caption>
                  <thead><tr><th scope="col">No.</th><th scope="col">Builder</th><th scope="col" className="num">Shipped</th></tr></thead>
                  <tbody>{builders.slice(0, 5).map((b, i) => (
                    <tr key={b.name} style={{ '--i': i, '--w': `${(b.count / bmax) * 100}%` }}>
                      <td className="rk">{pad2(i + 1)}</td>
                      <td className="nm"><span>{b.name}</span><i className="fill" aria-hidden="true" /></td>
                      <td className="num">{b.count}</td>
                    </tr>))}</tbody>
                </table>
              )}
              <div className="barcode rise r3" aria-hidden="true" />
            </section>

            <section className={cls(4)} aria-hidden={idx !== 4}>
              <div className="l">
                <h2 className="headline rise r1">Send this to your investors.</h2>
                <p className="caption rise r2">Anyone with the link can view this recap. No login needed, and it updates itself.</p>
                <button className="btn primary big rise r3" onClick={(e) => { e.stopPropagation(); share(); }}>Copy private investor link</button>
                <p className="toast" role="status">{copied ? (copied.ok ? 'Link copied. Paste it into your investor update.' : copied.url) : ''}</p>
              </div>
              {data.quote && (
                <figure className="postcard rise r2">
                  <div className="pc-msg">
                    <div className="pc-top">
                      <p className="micro">Postcard · {monthName(month, false)}</p>
                      {data.quote.kind === 'reply'
                        ? <span className="rubber ok pc-stamp" style={{ '--r': '-2deg' }}>Replied after delivery</span>
                        : <p className="micro pc-from">From the original request</p>}
                    </div>
                    <blockquote>“{data.quote.text}”</blockquote>
                    <figcaption className="micro">— {data.quote.customer}</figcaption>
                  </div>
                  <div className="pc-addr" aria-hidden="true">
                    <span className="postage" />
                    <Postmark label={monthName(month, false)} />
                    <Wave />
                    <div className="lines"><span className="micro">To: Whoever shipped it</span><i /><i /><i /></div>
                  </div>
                </figure>
              )}
            </section>
          </>
        )}
      </main>

      {declOpen && (
        <div className="scrim-form" role="dialog" aria-modal="true" onClick={() => setDeclOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(760px, 100%)' }}>
            <Declaration mode="setup" modal setup={setup || { settings: {}, projects: [] }} onSaved={refreshSetup} onCancel={() => setDeclOpen(false)} />
          </div>
        </div>
      )}
      {drawer && <Settings onClose={() => setDrawer(false)} onSaved={refreshSetup} />}
    </div>
  );
}
