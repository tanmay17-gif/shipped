import React, { useEffect, useId, useRef, useState } from 'react';
import { call } from './bridge.js';
import { errInfo } from './errors.js';

const RM = '(prefers-reduced-motion: reduce)';
// Projects of the wanted type; if the site has none of that type, offer all of them.
const optionsFor = (projects, type) => {
  const t = projects.filter((p) => p.type === type);
  return t.length ? t : projects;
};

/* Customs declaration form. mode "setup": full-page first run. mode "settings": same paper form, edit in place. */
export default function Declaration({ setup, mode = 'setup', modal = false, onSaved, onCancel }) {
  const s = setup?.settings || {};
  const projects = setup?.projects || [];
  const isSetup = mode === 'setup';
  const [dev, setDev] = useState(s.devProjectKey || '');
  const [jsm, setJsm] = useState(s.jsmProjectKey || '');
  const [company, setCompany] = useState(s.companyName || '');
  const spaces = setup?.spaces || [];
  const [space, setSpace] = useState(s.confluenceSpaceKey || '');
  const [autoSend, setAutoSend] = useState(!!s.autoSend);
  const [demo, setDemo] = useState(!isSetup && !!s.demoMode);
  const [errors, setErrors] = useState({});
  const [fail, setFail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stamped, setStamped] = useState(false);
  const uid = useId();
  const devRef = useRef(null), jsmRef = useRef(null), coRef = useRef(null), timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { devRef.current?.focus(); }, []);

  const devOpts = optionsFor(projects, 'software');
  const jsmOpts = optionsFor(projects, 'service_desk');
  const id = (k) => `${uid}-${k}`;

  const validate = () => {
    if (demo) return {};
    const e = {};
    if (!dev) e.dev = 'Choose the project where you build.';
    if (!jsm) e.jsm = 'Choose the project where customers ask.';
    if (!company.trim()) e.company = 'Enter your company name.';
    return e;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    if (busy || stamped) return;
    const v = validate();
    setErrors(v); setFail(null);
    const bad = v.dev ? devRef : v.jsm ? jsmRef : v.company ? coRef : null;
    if (bad) { bad.current?.focus(); return; }
    setBusy(true);
    const out = { demoMode: demo };
    if (dev) out.devProjectKey = dev;
    if (jsm) out.jsmProjectKey = jsm;
    if (company.trim()) out.companyName = company.trim();
    out.confluenceSpaceKey = space;
    out.autoSend = autoSend;
    try {
      await call('saveSettings', { settings: out });
      setStamped(true);
      timer.current = setTimeout(() => onSaved?.(), matchMedia(RM).matches ? 450 : 1000);
    } catch (e) { setFail(errInfo(e, 'Could not save your settings. Try again.')); setBusy(false); }
  };

  const explore = async () => {
    if (busy || stamped) return;
    setBusy(true); setFail(null);
    try { await call('saveSettings', { settings: { demoMode: true } }); onSaved?.(); }
    catch (e) { setFail(errInfo(e, 'Could not switch on demo data. Try again.')); setBusy(false); }
  };

  const list = Object.values(errors);
  const live = fail
    ? `${fail.denied ? "You don't have permission to change these settings." : fail.message} (${fail.code})`
    : list.length ? `Not saved: ${list.length} ${list.length === 1 ? 'field needs' : 'fields need'} attention. ${list.join(' ')}` : '';

  const form = (
    <form className={`decl ${stamped ? 'filed' : ''}`} onSubmit={submit} noValidate aria-labelledby={id('h')}>
      <header className="decl-head">
        <div>
          <p className="micro decl-form">{isSetup ? 'Form C-1 · Customs declaration' : 'Form C-1 · Amended declaration'}</p>
          <h1 id={id('h')}>{isSetup ? 'Declare your projects' : 'Settings'}</h1>
        </div>
        <p className="micro decl-pg" aria-hidden="true">Page 1 / 1</p>
      </header>
      {isSetup && <p className="decl-lead">Shipped isn't set up yet. Choose where your team builds and where customers ask, and Shipped starts telling customers when their request is done.</p>}

      <div className="decl-grid">
        <div className={`box ${errors.dev ? 'bad' : ''}`}>
          <label className="cap" htmlFor={id('dev')}><b>1.</b> Development project</label>
          <select id={id('dev')} ref={devRef} value={dev} onChange={(e) => setDev(e.target.value)}
            aria-invalid={!!errors.dev} aria-describedby={`${id('dev-h')}${errors.dev ? ' ' + id('dev-e') : ''}`}>
            <option value="">Choose a project</option>
            {devOpts.map((p) => <option key={p.key} value={p.key}>{p.key} · {p.name}</option>)}
          </select>
          <p className="hint" id={id('dev-h')}>Where features get built (Jira Software).</p>
          {errors.dev && <p className="fe" id={id('dev-e')}>{errors.dev}</p>}
        </div>
        <div className={`box ${errors.jsm ? 'bad' : ''}`}>
          <label className="cap" htmlFor={id('jsm')}><b>2.</b> Customer service project</label>
          <select id={id('jsm')} ref={jsmRef} value={jsm} onChange={(e) => setJsm(e.target.value)}
            aria-invalid={!!errors.jsm} aria-describedby={`${id('jsm-h')}${errors.jsm ? ' ' + id('jsm-e') : ''}`}>
            <option value="">Choose a project</option>
            {jsmOpts.map((p) => <option key={p.key} value={p.key}>{p.key} · {p.name}</option>)}
          </select>
          <p className="hint" id={id('jsm-h')}>Where customers send requests (Jira Service Management).</p>
          {errors.jsm && <p className="fe" id={id('jsm-e')}>{errors.jsm}</p>}
        </div>
        <div className={`box wide ${errors.company ? 'bad' : ''}`}>
          <label className="cap" htmlFor={id('co')}><b>3.</b> Company name</label>
          <input id={id('co')} ref={coRef} type="text" value={company} autoComplete="organization" onChange={(e) => setCompany(e.target.value)}
            aria-invalid={!!errors.company} aria-describedby={`${id('co-h')}${errors.company ? ' ' + id('co-e') : ''}`} placeholder="e.g. Loopwise" />
          <p className="hint" id={id('co-h')}>Signs the messages your customers receive.</p>
          {errors.company && <p className="fe" id={id('co-e')}>{errors.company}</p>}
        </div>
        <div className="box wide">
          <label className="cap" htmlFor={id('sp')}><b>4.</b> Confluence space (optional{isSetup ? '' : ' · for release notes'})</label>
          <select id={id('sp')} value={space} onChange={(e) => setSpace(e.target.value)} aria-describedby={id('sp-h')}>
            <option value="">None</option>
            {space && !spaces.some((x) => x.key === space) && <option value={space}>{space}</option>}
            {spaces.map((x) => <option key={x.key} value={x.key}>{x.key} · {x.name}</option>)}
          </select>
          <p className="hint" id={id('sp-h')}>Where each ship drafts a release note for Marketing.</p>
        </div>
        <div className="box wide">
          <label className="tog" htmlFor={id('auto')}>
            <input id={id('auto')} type="checkbox" checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)} aria-describedby={id('auto-h')} />
            <span><span className="tog-l">5. Send automatically on Done</span><br /><span className="hint" id={id('auto-h')}>When off, Shipped waits for you to hold the ship button.</span></span>
          </label>
        </div>
        {!isSetup && (
          <div className="box wide">
            <label className="tog" htmlFor={id('demo')}>
              <input id={id('demo')} type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
              <span><span className="tog-l">6. Demo data</span><br /><span className="hint">Show sample startup Loopwise instead of your real projects. Nothing is sent.</span></span>
            </label>
          </div>
        )}
      </div>

      <div className={`decl-live ${live ? 'on' : ''}`} aria-live="assertive" aria-atomic="true">
        {live && <><span className="rubber bad" style={{ '--r': '-2deg' }}>Returned</span><span>{live}</span></>}
      </div>

      <div className="decl-act">
        <button type="submit" className="btn primary" disabled={busy || stamped}>
          {busy && !stamped ? 'Saving…' : isSetup ? 'Save and start' : 'Save settings'}
        </button>
        {isSetup && !modal
          ? <button type="button" className="linkbtn" onClick={explore} disabled={busy || stamped}>Explore with demo data</button>
          : <button type="button" className="linkbtn" onClick={onCancel} disabled={busy || stamped}>{isSetup ? 'Keep using sample data' : 'Cancel'}</button>}
      </div>
      <div className="barcode decl-bc" aria-hidden="true" />
      {stamped && <div className="decl-stamp rubber ok stamp-a" aria-hidden="true">Declared</div>}
      <p className="sr" role="status">{stamped ? 'Saved. Loading your data.' : ''}</p>
    </form>
  );

  return isSetup && !modal ? <main className="declpage">{form}</main> : form;
}
