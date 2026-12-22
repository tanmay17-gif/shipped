import { mock } from './mock.js';

// @forge/bridge throws at import time outside Jira, so it is loaded lazily.
// Inside Jira -> real resolvers. Standalone in a browser -> mock data (mock.js).
const standalone = () => window.self === window.top;
let bridge;
const load = () => (bridge ||= import('@forge/bridge'));

export async function call(fn, payload = {}) {
  try {
    const { invoke } = await load();
    return await invoke(fn, payload);
  } catch (e) {
    if (standalone()) {
      await new Promise((r) => setTimeout(r, 450));
      return mock(fn, payload);
    }
    throw e;
  }
}

export async function getContext() {
  try {
    const { view } = await load();
    return await view.getContext();
  } catch {
    return null;
  }
}

export async function openUrl(url) {
  try {
    const { router } = await load();
    await router.open(url);
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

// Open the demand board (where the customs declaration lives). Resolves false when no router is available.
export async function openSetupPage() {
  try {
    const { router, view } = await load();
    const ctx = await view.getContext().catch(() => null);
    await router.navigate({ target: 'module', moduleKey: 'demand-board', ...(ctx?.extension?.project?.key ? { projectKey: ctx.extension.project.key } : {}) });
    return true;
  } catch { return false; }
}
