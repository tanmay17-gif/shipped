// Standalone preview data: fake startup "Loopwise".
const settings = { devProjectKey: 'LOOP', jsmProjectKey: 'HELP', companyName: 'Loopwise',
  messageTemplate: 'Hi {customerFirstName},\n\nOn {requestedOn} you asked us for "{featureSummary}". It is live today!\n\nThe {companyName} team',
  thankTemplate: 'Shipped to {count} customers. Thanks {builders}!' };
const names = ['Maya Okafor', 'Daniel Brandt', 'Priya Raman', 'Tomás Herrera', 'Hannah Weiss', 'Kofi Mensah', 'Lena Fischer', 'Arjun Mehta', 'Sofia Rossi', 'Noah Kim', 'Ines Duarte', 'Oskar Lindqvist', 'Amara Nwosu', 'Ethan Cole', 'Yuki Tanaka', 'Chloe Martin', 'Ravi Patel', 'Greta Novak', 'Mateo Silva', 'Zainab Ali', 'Jonas Becker', 'Mei Ling', 'Liam Walsh', 'Nadia Haddad', 'Felix Braun', 'Maximilian Alessandro von Hohenzollern-Sigmaringen'];

export async function mock(fn, p = {}) {
  const sm = setupMock(fn, p); if (sm !== undefined) return sm;
  const demo = st.demo;
  if (fn === 'getWrapped') {
    if (new URLSearchParams(location.search).get('empty') || p.month === '2026-06')
      return { demo, setupNeeded: wantSetup() && !st.declared, month: p.month, monthLabel: p.month, featuresShipped: 0, customersReached: 0, customerNames: [], topFeature: null, builders: [], quote: null, metrics: { avgDaysToClose: null }, accountsUnblocked: 0 };
    return { demo, setupNeeded: wantSetup() && !st.declared, month: p.month, monthLabel: p.month, featuresShipped: 8, customersReached: 37, customerNames: names,
      topFeature: { summary: 'CSV export for tasks and reports across every workspace, project and archived board', customers: 11 },
      builders: [{ name: 'Tanmay Chaudhary-Wellington-Smythe', count: 4 }, { name: 'Ava Lindholm', count: 3 }, { name: 'Marcus Webb', count: 1 }],
      quote: { text: 'I have been waiting for CSV export since March. My accountant is going to love this.', customer: 'Maya Okafor', kind: 'reply' }, metrics: { avgDaysToClose: 23 }, accountsUnblocked: 12 };
  }
  if (fn === 'getShareLink') return { url: 'https://example.atlassian-dev.net/x/share?token=3f9a1c0de8b7' };
  if (fn === 'rotateShareToken') return { url: 'https://example.atlassian-dev.net/x/share?token=a81c77f0be12' };
  throw new Error('mock: unknown resolver ' + fn);
}

// --- setup mock (shared shape): ?setup=1 previews the first-run form ---
const PROJECTS = [
  { key: 'LOOP', name: 'Loopwise App', type: 'software' }, { key: 'PLAT', name: 'Platform', type: 'software' },
  { key: 'HELP', name: 'Loopwise Help Center', type: 'service_desk' }, { key: 'SUP', name: 'Support Desk', type: 'service_desk' },
  { key: 'OPS', name: 'Operations', type: 'business' },
];
const SPACES = [{ key: 'PROD', name: 'Product' }, { key: 'MKT', name: 'Marketing' }, { key: 'DOCS', name: 'Docs' }];
const st = { declared: false, demo: true, settings: { ...(new URLSearchParams(location.search).get('setup') ? { devProjectKey: '', jsmProjectKey: '', companyName: '' } : { devProjectKey: 'LOOP', jsmProjectKey: 'HELP', companyName: 'Loopwise' }), messageTemplate: settings.messageTemplate, thankTemplate: settings.thankTemplate, confluenceSpaceKey: '', autoSend: false } };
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
