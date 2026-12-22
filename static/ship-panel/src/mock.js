// Standalone preview data: fake startup "Loopwise".
const people = [
  ['Maya Okafor', '2026-11-03'], ['Daniel Brandt', '2026-11-05'], ['Priya Raman', '2026-11-08'],
  ['Maximilian Alessandro von Hohenzollern-Sigmaringen', '2026-11-11'], ['Hannah Weiss', '2026-11-14'], ['Kofi Mensah', '2026-11-18'],
  ['Lena Fischer', '2026-11-21'],
];
const TODAY = new Date('2026-12-13').getTime();
const requests = people.map(([customerName, requestedOn], i) => ({
  requestKey: `HELP-${12 + i * 3}`, customerName, requestedOn, optedOut: i === 5, daysWaited: Math.round((TODAY - new Date(requestedOn).getTime()) / 86400000),
  summary: ['Export my tasks to CSV, including archived projects, custom fields and every comment thread', 'CSV download for reports', 'Need CSV export', 'Can I export to Excel?', 'Export board as CSV', 'Bulk export please', 'Data export for audit'][i],
}));
let shipped = null;
const reactions = [
  { customer: 'Maya Okafor', text: 'This is exactly what my accountant needed. Thank you for actually listening!', at: new Date(Date.now() - 86400000).toISOString() },
  { customer: 'Priya Raman', text: 'Works great, though the date column could use ISO format.', at: new Date(Date.now() - 3 * 86400000).toISOString() },
];
const ACCOUNTS = [{ name: 'Acme Corp', requests: 3 }, { name: 'Globex', requests: 2 }, { name: 'Initech', requests: 1 }];
const INDIVIDUALS = 1;
const ROUTES = () => ({
  support: { customersNotified: notified.size, failed: 0 },
  sales: { accounts: ACCOUNTS, individuals: INDIVIDUALS, note: 'CSV export is live (LOOP-142). Accounts that asked: Acme Corp (3), Globex (2), Initech (1). Plus 1 individual customer.' },
  marketing: { status: 'drafted', pageTitle: 'Release notes \u00b7 November 2026', url: '#demo' },
  finance: { month: '2026-11', monthLabel: 'November' },
});
const MSG = `Hi Maya,\n\nYou asked about this 2 times \u2014 the last on Nov 3: "Export my tasks to CSV, including archived projects and custom fields".\n\nGood news: CSV export is live today.\n\nYou weren't alone: 5 other customers asked for the same thing.\n\nThanks for your patience over the last 40 days.\n\nThank you for helping shape Loopwise.\nThe Loopwise team`;
const notified = new Set();
const sn = () => !!new URLSearchParams(location.search).get('setup') && !st.declared;

export async function mock(fn, p = {}) {
  const sm = setupMock(fn, p); if (sm !== undefined) return sm;
  const demo = st.demo;
  const key = p.issueKey || 'LOOP-142';
  if (fn === 'getIssueDemand') {
    if (new URLSearchParams(location.search).get('empty')) return { demo, setupNeeded: sn(), issueKey: key, summary: 'Dark mode', count: 0, requests: [], shipped: null, reactions: [], accounts: [], individuals: 0, routes: null };
    return { demo, setupNeeded: sn(), issueKey: key, summary: 'CSV export for tasks and reports across every workspace, project and archived board, including custom fields and comment threads', count: requests.length, requests, shipped, reactions, ready: !shipped && !!new URLSearchParams(location.search).get('ready'), accounts: ACCOUNTS, individuals: INDIVIDUALS, routes: shipped ? ROUTES() : null };
  }
  if (fn === 'previewMessage') return { demo, setupNeeded: sn(), message: MSG, customerName: 'Maya Okafor' };
  if (fn === 'shipNow') {
    await new Promise((r) => setTimeout(r, 900));
    const ex = new Set(p.exclude || []);
    const results = requests.filter((r) => !notified.has(r.requestKey)).map((r, i) => {
      if (r.optedOut) return { requestKey: r.requestKey, customerName: r.customerName, status: 'skipped', error: 'Customer opted out' };
      if (ex.has(r.requestKey)) return { requestKey: r.requestKey, customerName: r.customerName, status: 'skipped', error: 'Held back' };
      const bad = r.requestKey === 'HELP-24' && !p.force;
      return { requestKey: r.requestKey, customerName: r.customerName, status: bad ? 'failed' : 'sent', error: bad ? 'Request is closed for comments' : undefined };
    });
    results.filter((r) => r.status === 'sent').forEach((r) => notified.add(r.requestKey));
    shipped = { shippedAt: new Date().toISOString(), customersNotified: notified.size };
    return { demo, setupNeeded: sn(), status: 'partial', customersNotified: results.filter((r) => r.status === 'sent').length, results, routes: ROUTES() };
  }
  throw new Error('mock: unknown resolver ' + fn);
}

// --- setup mock (shared shape): ?setup=1 previews the first-run form ---
const PROJECTS = [
  { key: 'LOOP', name: 'Loopwise App', type: 'software' }, { key: 'PLAT', name: 'Platform', type: 'software' },
  { key: 'HELP', name: 'Loopwise Help Center', type: 'service_desk' }, { key: 'SUP', name: 'Support Desk', type: 'service_desk' },
  { key: 'OPS', name: 'Operations', type: 'business' },
];
const SPACES = [{ key: 'PROD', name: 'Product' }, { key: 'MKT', name: 'Marketing' }, { key: 'DOCS', name: 'Docs' }];
const st = { declared: false, demo: true, settings: { devProjectKey: '', jsmProjectKey: '', companyName: '', messageTemplate: '', thankTemplate: '', confluenceSpaceKey: '', autoSend: false } };
const wantSetup = () => !!new URLSearchParams(location.search).get('setup');
function setupMock(fn, p) {
  if (fn === 'getSetup') return { configured: !wantSetup() || st.declared, demo: st.demo, settings: { ...st.settings, demoMode: st.demo }, projects: PROJECTS, spaces: SPACES };
  if (fn === 'getSettings') return { ...st.settings, demoMode: st.demo };
  if (fn === 'saveSettings') {
    const v = p.settings || p;
    if ('demoMode' in v) st.demo = !!v.demoMode;
    Object.assign(st.settings, Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'demoMode')));
    st.declared = true;
    return { ...st.settings, demoMode: st.demo };
  }
  return undefined;
}
