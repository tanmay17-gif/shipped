# Shipped

**One Done in Jira. Every team told.**

Shipped closes the loop between what customers ask for and what you ship. A customer files a request in Jira Service Management, Scout (a Rovo agent) matches it to the feature it is about, and when a developer moves that issue to Done every linked customer gets a public "you asked, we built it" comment, Sales gets the account list, Marketing gets a release-notes section, and Finance gets the monthly recap (**Startup Wrapped**, the recap for finance and investors, shareable through a private link).

Built for Atlassian Codegeist 2026 on Forge (Node.js 22).

## What is in the app

| Module | Key | What it does |
|---|---|---|
| Trigger `avi:jira:updated:issue` | `on-issue-updated` | Detects a status change into the **Done status category** and runs the broadcast |
| Trigger `avi:jira:commented:issue` | `on-comment-added` | Keeps a customer's public reply to a shipped feature (KVS `reactions:<YYYY-MM>`), quoted first in Wrapped |
| Issue panel | `ship-panel` | "N customers asked for this", message preview, hold back or opt-out per customer, press-and-hold **Ship it**, delivery stamps and retry |
| Project page | `demand-board` | Features ranked by linked customers, plus an inbox of unlinked requests with one-click link suggestions |
| Global page | `wrapped` | Finance recap: Startup Wrapped, five animated slides |
| Rovo agent + 5 actions | `scout` | `suggest-links` first ("these 4 tickets look like LOOP-142, link them?"), then themes, links and new features. Always asks before linking |
| Web trigger | `share` | Public read-only Wrapped page, protected by a secret token (404 otherwise) |
| Scheduled trigger (daily) | `wrapped-snapshot` | Rebuilds the current month's Wrapped data |

Customer requests and dev issues are tied together with standard Jira issue links, so the data stays visible without the app. Storage is Forge KVS: settings, the share token, an idempotency lock per issue (`shipped:<issueKey>`) and the custom entity `ship-event` (the ledger, indexed by month and issue key).

Behaviour worth knowing:

- **Demo first**: until both project keys are saved the app is not configured, and every data resolver answers with the sample startup "Loopwise" flagged `setupNeeded: true` (the UI shows a "SAMPLE DATA" ribbon, no blocking setup screen). `shipNow` is simulated then.
- **Demo mode** (`demoMode` setting): every resolver answers from a fake startup, "Loopwise" (`src/lib/demo-data.js`), ship is simulated and nothing is written; responses carry `demo: true`. The investor share page always uses real stored snapshots.
- The default message quotes the customer's own words via `{customerWords}` (request summary, or the description's first sentence; about 120 characters). Resolver shapes are specified in `CONTRACT.md`.

- **Scout matchmaking** (`src/lib/match.js`): deterministic and free, no LLM. Summary plus the first 500 characters of the description, stopwords and support filler removed, light stemming and a small synonym map (csv, spreadsheet and excel all mean export), TF-IDF cosine against open features and features shipped in the last 30 days. Score 0.18 or more is suggested (0.35 or more is `high`). Dismissed pairs are stored in KVS (`dismissed:<requestKey>`) and never come back. Linking uses ordinary "Relates" issue links.
- **Recipient control**: label a request `shipped-optout` and it is never messaged. On the issue panel you can hold requests back (`shipNow { exclude }`). A request is never notified twice: the ship event records `notifiedKeys`, each send takes a per-request claim, and a forced re-ship only reaches requests that were not notified yet. The automatic Done trigger only sends when the `autoSend` setting is on (default off); otherwise the panel shows "Ready to ship".
- **Smarter messages**: the default template picks its lines from facts (a repeat ask, other customers who asked, a long wait). Variables `{askLine}`, `{crowdLine}`, `{patienceLine}`, `{daysWaited}`, `{requestCount}` and `{othersCount}` are available to custom templates; older templates keep working.
- Done detection uses the status category, so renamed workflows work.
- A ship is idempotent per issue and per request. Done, reopen, Done does not message customers twice. "Ship it" with `force` only reaches requests that were held back or failed earlier.
- Failures are recorded per request in the ship event (`status` is `sent`, `partial` or `failed`). If nobody could be notified the lock is released so a retry works.
- The share page is static HTML with inline CSS animations rendered from a stored snapshot (no Jira calls at view time). Rotating the token invalidates old links.
- The entity is named `ship-event` because Forge entity names must be lowercase.

## Layout

```
manifest.yml   src/index.js (resolvers)   src/trigger.js   src/reply-trigger.js   src/service.js   src/broadcast.js
src/actions/   src/share.js   src/snapshot.js   src/lib/{jira,jsm,ledger,message,wrapped,demand,...}.js
static/        Custom UI (ship-panel, demand-board, wrapped), built separately
test/          node:test unit tests, no network
```

## Setup

Prerequisites: Node 22+, the Forge CLI (`npm i -g @forge/cli`), `forge login`, and a Jira site with a Jira Software project (default key `LOOP`) and a JSM project (default key `HELP`). Project keys are set in the app's settings (they start empty, which is why a fresh install shows sample data).

```bash
npm install
# build each Custom UI so static/*/build contains index.html (see static/*/package.json)
forge register          # writes your real app id into manifest.yml (replaces REPLACE_ME)
forge deploy
forge install           # choose Jira, then your site
```

After changing scopes or permissions run `forge install --upgrade`. Run `forge tunnel` for live development and `forge logs` to watch the trigger.

Run the tests with `npm test` (no network, no Forge runtime).

### Optional: LLM personalisation

The Forge `llm` module is deliberately not declared, so the app has no LLM billing and the template message always works. The `useLlm` setting is stored (default `false`) so the flag is in place if you add:

```yaml
modules:
  llm:
    - key: shipped-llm
      model:
        - claude
```

## Delivery routes

One Done in Jira fans out to every business team (every team told): Support (the customer comments), Sales (accounts = JSM Organizations, plus a paste-ready note), Marketing (a section appended to the month's Confluence page `Release notes · <Month YYYY>` in the space set under `confluenceSpaceKey`) and Finance (the month it counts toward in the Startup Wrapped recap). Routes are stored on the ship event. The Marketing route needs the Confluence scopes `read:space:confluence`, `read:page:confluence` and `write:page:confluence`; run `forge install --upgrade` after deploying. See `CONTRACT.md` for the exact shapes.

## Two checks to do on day one

These behaviours are not verified from documentation, so confirm them on a real site before relying on them.

1. **Public JSM comment emails the customer.** Post one public comment on a test request:

   ```
   POST /rest/servicedeskapi/request/HELP-1/comment
   {"body": "test", "public": true}
   ```

   Confirm the customer receives an email. If it does not, fall back to a JSM customer notification rule.

2. **Issue links are readable.** Link a request to a dev issue (relates to), then call `GET /rest/api/3/issue/LOOP-1?fields=issuelinks` and confirm the request appears under `fields.issuelinks`. If it does not, store the links in the ledger instead.

Also worth a quick look: a trigger can lag up to about 3 minutes, which is why the panel has the instant **Ship it** button for live demos.
