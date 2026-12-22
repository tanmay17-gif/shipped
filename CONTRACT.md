# Resolver contract (backend `src/index.js` ↔ Custom UIs in `static/`)

Single source of truth for what each resolver returns. Backend maps to these shapes in `src/lib/view-models.js`; UIs read exactly these fields. Change this file first when a shape changes.

Every resolver response that reads app data includes `demo: boolean` (true when `settings.demoMode` is on).

## Setup
- `getSetup` → `{ configured, demo, settings, projects: [{ key, name, type }] }`
  - `configured` = demoMode is on, or both devProjectKey and jsmProjectKey are set.
  - `type` is Jira's `projectTypeKey` (`software`, `service_desk`, `business`).
- `getSettings` → `{ devProjectKey, jsmProjectKey, companyName, messageTemplate, thankTemplate, demoMode }`
- `saveSettings { settings }` (also accepts the same fields flat) → saved settings. `demoMode: boolean` is accepted.

## Issue panel
- `getIssueDemand { issueKey }` → `{ demo, issueKey, summary, count, requests: [{ requestKey, customerName, requestedOn, summary }], shipped: null | { shippedAt, customersNotified }, reactions: [{ customer, text, at }] }`
- `previewMessage { issueKey }` → `{ demo, message, customerName }`
- `shipNow { issueKey, force }` → `{ demo, status, reason?, customersNotified, results: [{ requestKey, customerName, status: 'sent'|'failed'|'skipped', error? }] }`
  - In demo mode nothing is sent or stored: results are simulated (all sent except one failed with error "Request is closed for comments").

## Demand board
- `getDemandBoard` → `{ demo, features: [{ issueKey, summary, status: 'todo'|'inprogress'|'shipped', customers }], unlinked: [{ requestKey, summary, customerName, createdAt }], metrics: { loopClosedRate, customersWaiting, avgDaysWaiting, longestWaitDays } }`
  - `loopClosedRate`: 0–1, customers notified ÷ customers linked to shipped features (null when nothing shipped).
  - `customersWaiting`: distinct customers linked to features not yet shipped.
  - `avgDaysWaiting` / `longestWaitDays`: whole days since request creation, over requests linked to unshipped features (null when none).

## Startup Wrapped
- `getWrapped { month: 'YYYY-MM' }` → `{ demo, month, monthLabel, featuresShipped, customersReached, customerNames, topFeature: { summary, customers } | null, builders: [{ name, count }], quote: { text, customer, kind: 'reply'|'request' } | null, metrics: { avgDaysToClose } }`
  - `quote` prefers the latest customer reply (kind `reply`) that month, else a request summary (kind `request`).
  - `avgDaysToClose`: average whole days from request creation to the ship date, over customers notified that month (null when none).
- `getShareLink` → `{ url }`; `rotateShareToken` → `{ url }`

## Message templates
Variables: `{customerFirstName}`, `{featureSummary}`, `{requestedOn}`, `{companyName}`, `{customerWords}` (the customer's own request text, trimmed to ~120 chars at a word boundary, no trailing punctuation).
Default message template:
```
Hi {customerFirstName},

On {requestedOn} you asked us: "{customerWords}".

Good news: {featureSummary} is live today.

Thank you for helping shape {companyName}.
The {companyName} team
```

## Delivery routes (one Done → every business team)
One ship fans out to four routes. Pitch: "One Done in Jira, and every business team gets the right information in front of them."

**Accounts (for Sales).** A request's account is its JSM Organization (find the field via GET /rest/api/3/field where `schema.custom` is `com.atlassian.servicedesk:sd-customer-organizations`; a request can have several, use the first). Requests with no organization count as individual customers.

**Settings / setup additions**
- `settings.confluenceSpaceKey` (optional string, Confluence space key; empty disables the Marketing route).
- `getSetup` adds `spaces: [{ key, name }]` (Confluence spaces; `[]` if Confluence is unavailable or the call fails).

**Shapes added to existing resolvers**
- `getIssueDemand` adds `accounts: [{ name, requests }]` (sorted by requests desc), `individuals` (count of linked requests with no organization), and `routes` (the stored routes of the last ship, same shape as below, or `null`).
- `shipNow` adds `routes`:
  ```
  {
    support:   { customersNotified, failed },
    sales:     { accounts: [{ name, requests }], individuals, note },
    marketing: { status: 'drafted' | 'updated' | 'skipped' | 'failed', pageTitle, url, reason? },
    finance:   { month, monthLabel }
  }
  ```
  - `sales.note`: plain text ready to paste in Slack or a CRM, e.g. `CSV export is live (LOOP-142). Accounts that asked: Acme Corp (3), Globex (2). Plus 2 individual customers.`
  - `marketing`: append a section for this feature to the month's Confluence page titled `Release notes · <Month YYYY>` in `confluenceSpaceKey` (create the page if missing → `drafted`, else append → `updated`). Section: feature summary as heading, the issue description's first paragraph, "Requested by N customers across M accounts", one customer quote (latest reply for the feature, else a request summary), and builder credit. `skipped` with reason `No Confluence space set` when the setting is empty. A failure here never fails the ship.
  - Routes are stored on the ship event (`routes` attribute) so `getIssueDemand.routes` shows them later.
- `getDemandBoard` features add `accounts` (distinct organizations among linked requests).
- `getWrapped` adds `accountsUnblocked` (distinct organizations notified that month).
- Demo mode simulates all four routes (marketing `drafted` with a placeholder url `#demo`), writes nothing.

## Customer replies (reactions)
Trigger on `avi:jira:commented:issue`. Store a reaction when all hold: the issue is in the JSM project; the comment is public and its author is the request's reporter; the request is linked to a shipped feature; the comment was created after that feature's ship time. Stored per month in KVS (`reactions:<YYYY-MM>`, newest first, max 50): `{ featureKey, requestKey, customer, text (≤ 280 chars), at }`.

## Judge-review upgrades (v3)
Pitch line used everywhere (board subtitle, manifest descriptions, README): **"One Done in Jira. Every team told."** Startup Wrapped is framed as the Finance route ("monthly recap for finance and investors"), not the headline.

### 1. Scout matchmaking (fix "tickets are never linked")
Deterministic, free, no LLM: `src/lib/match.js`.
- Text = summary + first 500 chars of description. Lowercase, strip punctuation/URLs, drop stopwords (English + support filler: please, hi, thanks, would, could, need, want, able, feature, request, add, support, app), light stemming (strip `ing`, `ed`, `es`, `s` when the stem stays ≥3 chars), plus a small synonym map (csv→export, spreadsheet→export, excel→export, sso→login, okta→login, saml→login, dark→theme, night→theme, mobile→phone, offline→phone, slack→notify, alert→notify, reminder→notify, recurring→repeat).
- Score = TF-IDF cosine between the request and each candidate feature (features from the board query that are not shipped, plus shipped in the last 30 days), IDF over requests+features in the call.
- Suggest the best feature when score ≥ 0.18. `confidence`: `high` ≥ 0.35, else `medium`. `matchedTerms`: up to 4 shared terms with the highest weight (original words, not stems where possible).
- Dismissed pairs are stored in KVS `dismissed:<requestKey>` (array of featureKeys) and never suggested again.

Shapes:
- `getDemandBoard.unlinked[]` adds `suggestion: null | { featureKey, featureSummary, score, confidence: 'high'|'medium', matchedTerms: [string] }`.
- `getDemandBoard` adds `suggestionsCount` (unlinked with a suggestion).
- New resolver `linkRequest { requestKey, featureKey }` → `{ demo, ok, error? }`. Creates a "Relates" issue link (reuse the existing link helper used by the `link-requests` Rovo action). Demo: returns ok, stores nothing (UI updates locally).
- New resolver `linkAllSuggested { pairs: [{ requestKey, featureKey }] }` → `{ demo, linked, failed: [{ requestKey, error }] }`, max 25 pairs.
- New resolver `dismissSuggestion { requestKey, featureKey }` → `{ demo, ok }`.
- New Rovo action `suggest-links` (GET): returns the unlinked requests with suggestions (requestKey, summary, customer, featureKey, featureSummary, confidence, matchedTerms) so Scout can say "These 4 tickets look like LOOP-142 — link them?" and, on confirmation, call `link-requests`. Update the agent prompt to call `suggest-links` first when asked to triage, sort, or tidy requests, and always ask before linking.

### 2. Recipient control (fix "auto-emailing customers is scary")
- `getIssueDemand.requests[]` adds `optedOut: boolean` (JSM request has label `shipped-optout`) and `daysWaited` (whole days since creation).
- `shipNow { issueKey, force, exclude: [requestKey] }`: excluded and opted-out requests get result status `skipped` with error `Held back` / `Customer opted out`. They are not marked notified and can be shipped later with a new `shipNow` call (`force` true) — the lock must allow re-shipping only to not-yet-notified requests (never notify a request twice; track notified requestKeys on the ship event `notifiedKeys`).
- The automatic Done trigger never sends to opted-out requests, and only sends automatically when `settings.autoSend` is true (default **false**: on Done the panel shows "Ready to ship" and waits for the hold). Add `autoSend` to settings.

### 3. Smarter messages (fix "it's just a template")
New variables: `{daysWaited}`, `{requestCount}` (requests by this customer linked to the feature), `{othersCount}` (other customers who asked the same).
Message builder chooses a line by facts, no LLM:
- If the customer has ≥2 linked requests: "You asked about this {requestCount} times — the last on {requestedOn}: "{customerWords}"." instead of the single-ask line.
- Adds after the good-news line, when othersCount ≥ 2: "You weren't alone: {othersCount} other customers asked for the same thing." 
- When daysWaited ≥ 30: "Thanks for your patience over the last {daysWaited} days." 
Default template becomes:
```
Hi {customerFirstName},

{askLine}

Good news: {featureSummary} is live today.{crowdLine}{patienceLine}

Thank you for helping shape {companyName}.
The {companyName} team
```
`{askLine}`, `{crowdLine}`, `{patienceLine}` are computed (crowd/patience lines start with a blank line or are empty). Custom templates may use them too.

### 4. Demo first (fix "judges see an empty app")
- When the app is not configured (`configured:false`), every data resolver (`getIssueDemand`, `previewMessage`, `getDemandBoard`, `getWrapped`) returns demo data with `demo: true` and `setupNeeded: true`. `shipNow` in that state is simulated. Every response adds `setupNeeded: boolean`.
- UIs: when `setupNeeded`, show the demo data immediately with the hazard ribbon reading "SAMPLE DATA · SET UP YOUR PROJECTS →" (ribbon is a button opening the customs declaration). No blocking setup screen on first load.
- Demo data adds 3 unlinked requests with clear suggestions (e.g. "Can I download my boards as a spreadsheet?" → CSV export, high), 1 medium, 1 with none; and one recipient with `optedOut: true` on the top feature.

### v3 backend notes (as built)
- Unconfigured = empty `devProjectKey`/`jsmProjectKey` (defaults are empty) and demoMode off.
- `getIssueDemand` adds `ready` (issue is Done and not yet shipped).
- Forced re-ship only reaches not-yet-notified requests; if none remain → `status: 'skipped'`, `reason: 'nothing-to-send'`, with result rows.
- A request whose opt-out label can't be read is held back as `failed`.
- `getSettings` / `getSetup.settings` include `autoSend`; `getSetup` includes `setupNeeded`.
