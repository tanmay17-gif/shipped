<div align="center">

<img src="docs/screenshots/hero.jpg" alt="Shipped – You asked. We built it." width="100%" />

# Shipped

**One Done in Jira. Every team told.**

An Atlassian Forge app that tells every customer who asked for a feature, the moment it ships, and tells Sales, Marketing and Finance too.

[**Install on your Atlassian site**](https://developer.atlassian.com/console/install/a88465dd-8d20-4077-885c-2429b2bf5a83?signature=AYABePn3Ih3dCR5HHCe5oIjOhXkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJzke4ebCMwiaqY2dnT3boAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJFzOQpJ9qS116Ks2QIBEIA738xx7KirbMtVflt0ujrTJVOFUINEL%2BXolatc8GupxH4S%2FNO15w%2BJrta8U3BkHat1JrGVNWEaNveMCu8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEWwuqi6vQRtCuQqAqqtOZzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjOZ4rxJfPfV7U0owAgEQgDsrzl8WHLn3cGHAMtW0wPQqnIypOAbjtwDL1glWvQH4VrUXTQ%2BjI%2FaxCZtLM462%2BdEbMgwsdlG1pv4TNAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASqMCXEG7Pg%2FDfThEb0IM04AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwxl9xp23yMX5XzQ4cCARCAO4dQ3qREKF7TVTTZmmNVoBjON35Ds1J5KrLECNVJolV30TPt4pZI0Y7IEbCgV7QWvYfm%2BU%2FblFOsEslCAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGK6eBNMIGfiRGkFGGb%2BSIX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKuNdr9zIXCu1Le%2FMwtr8Ndbawg8m4huMtVaQOqlKiFHlzxSwHeiJcRBJ%2FrK7QnQMrqSDOG1uX8tXg%2FFrLH2RphCEo%3D&product=jira&product=confluence)

![Built on Forge](https://img.shields.io/badge/Built%20on-Atlassian%20Forge-0052CC)
![Jira](https://img.shields.io/badge/Jira-issue%20panel%20%C2%B7%20project%20page%20%C2%B7%20global%20page-0052CC)
![Rovo](https://img.shields.io/badge/Rovo-agent%20%2B%205%20actions-6554C0)
![Node 22](https://img.shields.io/badge/Node.js-22-339933)
![Tests](https://img.shields.io/badge/tests-191%20passing-1E6B4A)
![Codegeist 2026](https://img.shields.io/badge/Codegeist%202026-Apps%20for%20Business%20Teams-FF4F1A)

</div>

---

## The problem

A customer writes in: *"Can I export my tasks to CSV?"* Support logs it, product schedules it, and months later an engineer moves the Jira issue to **Done**… and the customer who asked never hears about it.

- The customer who waited 40 days churns before they learn the feature exists.
- Sales doesn't know which accounts were blocked on it.
- Marketing writes release notes from memory.
- Finance can't show investors what the team delivered for customers.

All of that context already lives in Atlassian. Nothing connects the moment work is **done** to the people who were **waiting** for it.

## What Shipped does

When a Jira issue ships, Shipped finds every customer who asked for it through linked **Jira Service Management** requests. It writes each one a personal *"you asked, we built it"* reply that quotes their own words and how long they waited, and posts it as a public comment on their request, so **JSM emails it to them**. There's no new email system and no new customer list.

The same Done fans out to every business team:

| Route | What the team gets |
|---|---|
| 🟥 **Support** | Every customer who asked is told, personally, in their existing ticket |
| 🟦 **Sales** | The accounts that were blocked on the feature, plus a ready-to-paste note |
| 🟨 **Marketing** | A section in the month's **Confluence** release-notes page |
| 🟩 **Finance** | The ship counts toward **Startup Wrapped**, a monthly recap for the team and investors |

> **Tested for real:** on a live Jira Cloud site, a customer's JSM request was linked to a Jira issue and shipped from the panel. The personal reply arrived in the customer's actual email inbox.

## Screenshots

| Demand board (project page) | Scout routes unlinked requests (Rovo) |
|---|---|
| ![Demand board](docs/screenshots/demand-board.jpg) | ![Scout](docs/screenshots/scout.jpg) |
| **Ship it panel (every issue)** | **Every team told** |
| ![Ship it panel](docs/screenshots/ship-panel.jpg) | ![Routes](docs/screenshots/every-team-told.jpg) |
| **Startup Wrapped (global page)** | |
| ![Startup Wrapped](docs/screenshots/startup-wrapped.jpg) | |

*Screenshots use the built-in sample startup, "Loopwise".*

## How it works

```mermaid
flowchart LR
  C[Customer asks<br/>in JSM] --> S[Scout links the request<br/>to a Jira feature]
  S --> D[Engineer moves<br/>the issue to Done]
  D --> P[Ship it panel<br/>review · hold back · press and hold]
  P --> SUP[Support<br/>personal reply, emailed by JSM]
  P --> SAL[Sales<br/>accounts unblocked + note]
  P --> MKT[Marketing<br/>Confluence release notes]
  P --> FIN[Finance<br/>Startup Wrapped recap]
  SUP --> R[Customer replies<br/>flow back into Jira]
```

## Features

**Ship it panel** (`jira:issuePanel`)
- Shows everyone who asked, how long each has waited, and a preview of their personal message
- Hold any customer back; customers labelled `shipped-optout` are never messaged
- A deliberate **press and hold** ships it; delivery is stamped per customer (Delivered, Held, Opted out, Returned), with retry for anything that bounced
- Customer replies to the message appear right in the panel

**Demand board** (`jira:projectPage`)
- A "departures board" of the backlog, ranked by real customer demand: customers, accounts, days waited, status
- An inbox of unlinked requests with one-click link suggestions, or link all high-confidence matches at once

**Shipped Scout** (`rovo:agent` + 5 actions)
- `suggest-links`, `get-open-requests`, `get-backlog`, `link-requests` and `create-feature`
- Matches stray support requests to the right feature and explains why, showing the shared terms; always asks before linking

**Startup Wrapped** (`jira:globalPage`)
- A monthly slide-style recap: features shipped, customers reached, average days from ask to shipped, accounts unblocked, the people who built it
- A private, token-protected share link for investors, served by a Forge web trigger

## Design decisions

- **Deterministic matching, no LLM bill.** Scout's suggestions come from a TF-IDF matcher (`src/lib/match.js`) with stopwords, light stemming and a synonym map (csv, spreadsheet and excel all mean *export*). A score of 0.18 or more is suggested and 0.35 or more is high confidence. It's fast, explainable, free and never invents a link. Dismissed pairs never come back.
- **Safe by default.** Automatic sending on Done is **off** (`autoSend`); a human presses and holds. A request is never notified twice: every ship records `notifiedKeys`, each send takes a per-request claim, and a re-ship only reaches requests that were held back or failed.
- **Robust Done detection.** Done is detected by status *category*, so renamed workflows still work. Done → reopen → Done never messages customers twice.
- **Demo first.** Until the project keys are configured, every screen shows the sample startup "Loopwise" with a *Sample data* ribbon, so a new admin sees the value before connecting anything.
- **Smart messages.** The default template picks its lines from the facts: a repeat ask, other customers who asked, a long wait. Custom templates can use `{customerWords}`, `{askLine}`, `{crowdLine}`, `{patienceLine}`, `{daysWaited}`, `{requestCount}` and `{othersCount}`.
- **A design with a point of view.** The UI follows a "shipping manifest" art direction, with kraft paper, ink, postal stamps and departure boards, built to WCAG AA contrast with visible focus states. See [`static/DESIGN.md`](static/DESIGN.md).

## Architecture

| Forge module | Key | Purpose |
|---|---|---|
| Trigger `avi:jira:updated:issue` | `on-issue-updated` | Detects the move into the Done category |
| Trigger `avi:jira:commented:issue` | `on-comment-added` | Captures customer replies to a shipped feature |
| Issue panel | `ship-panel` | Review, hold back and ship; delivery stamps and routes |
| Project page | `demand-board` | Demand ranking and unlinked-request inbox |
| Global page | `wrapped` | Startup Wrapped monthly recap |
| Rovo agent | `scout` | Link suggestions and backlog actions |
| Web trigger | `share` | Read-only investor page behind a secret token |
| Scheduled trigger | `wrapped-snapshot` | Rebuilds the current month's recap daily |

**Storage** is Forge storage: settings, the share token, a per-issue idempotency lock, dismissed suggestions, and the custom entity `ship-event` (the delivery ledger, indexed by month and by issue). Customer requests and features are tied together with ordinary Jira issue links ("Relates"), so the data stays visible without the app. Resolver shapes are specified in [`CONTRACT.md`](CONTRACT.md).

```
manifest.yml           Forge modules, scopes, storage
src/index.js           Custom UI resolvers
src/trigger.js         Done detection
src/reply-trigger.js   Customer replies
src/broadcast.js       Sending, claims and delivery results
src/actions/           Rovo agent actions
src/share.js           Investor share page (web trigger)
src/lib/               jira, jsm, confluence, ledger, match, message, routes, wrapped, …
static/                Custom UI apps: ship-panel, demand-board, wrapped (React + Vite)
scripts/               Demo data seeder
test/                  node:test unit tests (no network)
```

## Getting started

**Prerequisites:** Node.js 22+, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) (`npm i -g @forge/cli`, then `forge login`), and an Atlassian Cloud site with a Jira Software project and a Jira Service Management project.

```bash
git clone https://github.com/tanmay17-gif/shipped.git
cd shipped
npm install

# Build the three Custom UI apps
for app in ship-panel demand-board wrapped; do
  (cd static/$app && npm install && npm run build)
done

forge register   # use your own app id
forge deploy
forge install    # choose Jira (and Confluence for the Marketing route), then your site
```

Then open any Jira issue, find the **Shipped** panel, and set your Jira and JSM project keys in its settings. Until you do, it runs on sample data.

- After changing scopes, run `forge install --upgrade`.
- For live development use `forge tunnel`, and `forge logs` to watch the triggers.
- The Marketing route needs a Confluence space chosen in settings.

### Sample data

`scripts/seed.mjs` creates the fictional startup "Loopwise" on your site: 25 customers, 40 requests across 6 themes, 6 features, the links between them, and 3 features already shipped. See [`scripts/README.md`](scripts/README.md).

## Tests

```bash
npm test
```

191 unit tests run with Node's built-in test runner, with no network or Forge runtime needed. They cover message generation, matching, routing, opt-outs, idempotency, Wrapped metrics and share-token security.

## Privacy

Shipped runs entirely on Atlassian's platform. It reads Jira issues, JSM requests (including the requesting customer's name, email and request text) and Confluence pages only on sites where it's installed. It stores customer display names, Atlassian account IDs, issue keys and delivery results in Forge storage to prevent duplicate messages and build the monthly recap. Nothing is sent to servers outside Atlassian.

## Roadmap

- Atlassian Marketplace listing
- Slack and Microsoft Teams posts for the Sales and Marketing routes
- Weight demand by account value, so the board shows which features unblock the most revenue
- Teamwork Graph signals beyond JSM (sales calls, community posts)
- Customer-facing "you asked, we built" pages per account

---

<div align="center">

Built by [Tanmay Chaudhary](https://github.com/tanmay17-gif) for **Atlassian Codegeist 2026 · Apps for Business Teams**

</div>
