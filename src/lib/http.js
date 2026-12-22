import api from '@forge/api';

/** Error for a non-2xx Atlassian API response. Carries status only; bodies are summarised, never tokens. */
export class ApiError extends Error {
  constructor(status, label, detail) {
    super(`${label} failed with HTTP ${status}${detail ? `: ${detail}` : ''}`);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Default transport: calls Jira/JSM as the app. Tests inject their own function with the same shape. */
export const requestAsApp = (route, init) => api.asApp().requestJira(route, init);

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

export const jsonRequest = (method, body) => ({
  method,
  headers: JSON_HEADERS,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/** Parses a JSON response or throws an ApiError that names the operation. */
export async function readJson(response, label) {
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new ApiError(response.status, label, text.slice(0, 200));
  }
  return response.status === 204 ? null : response.json();
}

/** Default transport for Confluence: calls the Confluence REST API as the app. */
export const requestConfluenceAsApp = (route, init) => api.asApp().requestConfluence(route, init);
