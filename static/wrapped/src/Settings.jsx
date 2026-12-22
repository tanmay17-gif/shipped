import React, { useEffect, useRef, useState } from 'react';
import { call } from './bridge.js';
import { errInfo } from './errors.js';

const FIELDS = [
  ['companyName', 'Company name', 'input', 'Signs the messages your customers receive, for example Loopwise.'],
  ['devProjectKey', 'Dev project key', 'input', 'The Jira Software project where you build, for example LOOP.'],
  ['jsmProjectKey', 'Service project key', 'input', 'The Jira Service Management project where customers ask, for example HELP.'],
  ['confluenceSpaceKey', 'Confluence space (optional)', 'space', 'Where release notes for Marketing are drafted. Choose None to turn this off.'],
  ['messageTemplate', 'Customer message', 'textarea', 'Placeholders you can use: {customerFirstName} {featureSummary} {requestedOn} {companyName}'],
  ['thankTemplate', 'Thank-you comment', 'textarea', 'Posted on the development issue to credit the builders.'],
];

export default function Settings({ onClose, onSaved }) {
  const [s, setS] = useState(null);
  const [spaces, setSpaces] = useState([]);
  const [error, setError] = useState(null);
  const [state, setState] = useState('idle');
  const first = useRef(null);
  const panel = useRef(null);

  useEffect(() => { call('getSetup').then((r) => setSpaces(r?.spaces || [])).catch(() => {}); }, []);
  useEffect(() => { call('getSettings').then(setS).catch((e) => setError(errInfo(e, 'Could not load settings. Close this panel and try again.'))); }, []);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => { if (s) first.current?.focus(); else panel.current?.focus(); }, [s]);

  const save = async (e) => {
    e.preventDefault(); setState('saving'); setError(null);
    try { await call('saveSettings', { settings: s }); setState('saved'); setTimeout(() => { onClose(); onSaved?.(); }, 700); }
    catch (err) { setError(errInfo(err, 'Could not save your settings. Try again.')); setState('idle'); }
  };

  return (
    <div className="scrim" onClick={onClose}>
      <aside ref={panel} tabIndex={-1} className="drawer" role="dialog" aria-modal="true" aria-labelledby="set-h" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><p className="micro soft">Form S-1 · Shipping instructions</p><h2 id="set-h">Settings</h2></div>
          <button className="ctl" onClick={onClose} aria-label="Close settings">Close</button>
        </header>
        <div className="barcode" aria-hidden="true" />
        {!s && !error && <div className="sk-form" aria-busy="true"><p className="micro" role="status">Loading settings…</p><i /><i /><i /></div>}
        {s && (
          <form onSubmit={save}>
            {FIELDS.map(([k, label, kind, hint], i) => (
              <label key={k}><span className="micro">{String(i + 1).padStart(2, '0')} · {label}</span>
                {kind === 'space'
                  ? <select value={s[k] || ''} onChange={(e) => setS({ ...s, [k]: e.target.value })}>
                      <option value="">None</option>
                      {s[k] && !spaces.some((x) => x.key === s[k]) && <option value={s[k]}>{s[k]}</option>}
                      {spaces.map((x) => <option key={x.key} value={x.key}>{x.key} · {x.name}</option>)}
                    </select>
                  : kind === 'input'
                  ? <input ref={i === 0 ? first : null} value={s[k] || ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
                  : <textarea rows={5} value={s[k] || ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} />}
                <small>{hint}</small></label>
            ))}
            <label className="toggle"><input type="checkbox" checked={!!s.autoSend} onChange={(e) => setS({ ...s, autoSend: e.target.checked })} />
              <span><span className="tog-l">Send automatically on Done</span><small>When off, Shipped waits for you to hold the ship button.</small></span></label>
            <label className="toggle"><input type="checkbox" checked={!!s.demoMode} onChange={(e) => setS({ ...s, demoMode: e.target.checked })} />
              <span><span className="tog-l">Demo data</span><small>Show sample startup Loopwise instead of your real projects. Nothing is sent.</small></span></label>
            <button className="btn primary" disabled={state !== 'idle'}>{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Save settings'}</button>
          </form>
        )}
        {error && (
          <div className="err" role="alert">
            <p className="micro code">{error.code}</p>
            <p>{error.denied ? "You don't have permission to change these settings." : error.message}</p>
          </div>
        )}
      </aside>
    </div>
  );
}
