// Standalone preview data: fake startup "Loopwise".
export async function mock(fn, p = {}) {
  const sm = setupMock(fn, p); if (sm !== undefined) return sm;
  const qs = new URLSearchParams(location.search);
  if (fn === 'linkRequest') { await new Promise((r) => setTimeout(r, 300)); return qs.get('linkfail') && p.requestKey === 'HELP-44' ? { demo: true, ok: false, error: 'Issue link type "Relates" is not available' } : { demo: true, ok: true }; }
  if (fn === 'dismissSuggestion') return { demo: true, ok: true };
  if (fn === 'linkAllSuggested') { await new Promise((r) => setTimeout(r, 400)); const pairs = p.pairs || []; const bad = qs.get('linkfail') ? pairs.filter((x) => x.requestKey === 'HELP-44') : []; return { demo: true, linked: pairs.length - bad.length, failed: bad.map((x) => ({ requestKey: x.requestKey, error: 'Issue link type "Relates" is not available' })) }; }
  if (fn !== 'getDemandBoard') throw new Error('mock: unknown resolver ' + fn);
  const demo = st.demo;
  const setupNeeded = wantSetup() && !st.declared;
  if (qs.get('empty')) return { demo, setupNeeded, suggestionsCount: 0, features: [], unlinked: [], metrics: { loopClosedRate: null, customersWaiting: 0, avgDaysWaiting: null, longestWaitDays: null } };
  return {
    demo, setupNeeded, suggestionsCount: 4,
    metrics: { loopClosedRate: 0.82, customersWaiting: 31, avgDaysWaiting: 23, longestWaitDays: 64 },
    features: [
      { issueKey: 'LOOP-142', accounts: 6, summary: 'CSV export for tasks and reports across every workspace, project and archived board', status: 'inprogress', customers: 11, passengers: ['Acme Logistics', 'Birchwood Co', 'Corvid Labs', 'Delta Print', 'Elm & Oak', 'Fathom Ltd', 'Granite HQ', 'Harbor Foods', 'Ionic Works', 'Juniper AI', 'Kestrel Bank'] },
      { issueKey: 'LOOP-118', accounts: 4, summary: 'Dark mode', status: 'todo', customers: 9, passengers: ['Maya Okafor', 'Daniel Brandt', 'Priya Raman'] },
      { issueKey: 'LOOP-131', accounts: 3, summary: 'Slack alerts for due tasks', status: 'todo', customers: 7 },
      { issueKey: 'LOOP-097', accounts: 2, summary: 'SSO with Google and Okta', status: 'shipped', customers: 6 },
      { issueKey: 'LOOP-155', accounts: 2, summary: 'Mobile offline mode', status: 'todo', customers: 4 },
      { issueKey: 'LOOP-160', accounts: 1, summary: 'Recurring tasks', status: 'shipped', customers: 3 },
    ],
    unlinked: [
      { requestKey: 'HELP-41', summary: 'Can I download my boards as a spreadsheet?', customerName: 'Maya Okafor', createdAt: '2026-12-08', suggestion: { featureKey: 'LOOP-142', featureSummary: 'CSV export', score: 0.52, confidence: 'high', matchedTerms: ['spreadsheet', 'export'] } },
      { requestKey: 'HELP-42', summary: 'Please add a night theme for evenings', customerName: 'Daniel Brandt', createdAt: '2026-12-09', suggestion: { featureKey: 'LOOP-118', featureSummary: 'Dark mode', score: 0.47, confidence: 'high', matchedTerms: ['night', 'theme'] } },
      { requestKey: 'HELP-44', summary: 'Ping me on Slack when a task is due', customerName: 'Priya Raman', createdAt: '2026-12-10', suggestion: { featureKey: 'LOOP-131', featureSummary: 'Slack alerts for due tasks', score: 0.41, confidence: 'high', matchedTerms: ['slack', 'due'] } },
      { requestKey: 'HELP-47', summary: 'Works without wifi on my phone sometimes', customerName: 'Kofi Mensah', createdAt: '2026-12-11', suggestion: { featureKey: 'LOOP-155', featureSummary: 'Mobile offline mode', score: 0.24, confidence: 'medium', matchedTerms: ['phone'] } },
      { requestKey: 'HELP-49', summary: 'Keyboard shortcuts for the board', customerName: 'Lena Fischer', createdAt: '2026-12-12', suggestion: null },
    ],
  };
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
