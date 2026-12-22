# Demo data seeder

Creates the fictional startup "Loopwise": 25 customers, 40 requests (6 themes) in a JSM project, 6 feature stories in a dev project, links between them, and 3 features moved to Done.

## Setup
Create two projects first: a Jira Software project (default key `LOOP`) and a Jira Service Management project (default key `HELP`) with at least one request type.

```
export ATLASSIAN_SITE=yoursite.atlassian.net
export ATLASSIAN_EMAIL=you@example.com
export ATLASSIAN_API_TOKEN=...        # https://id.atlassian.com/manage-profile/security/api-tokens
export DEMO_EMAIL=you@example.com     # optional: one customer becomes you+loopwise@example.com
# optional: DEV_PROJECT_KEY=LOOP JSM_PROJECT_KEY=HELP

node scripts/seed.mjs            # idempotent; safe to re-run
node scripts/seed.mjs --reset    # delete everything labelled shipped-demo (prompts; add --yes to skip)
```

Requires Node 22+. Everything created is labelled `shipped-demo`. Reset deletes the labelled issues and removes demo customers from the service desk (the Atlassian customer accounts themselves remain).

Note: issues are created now, so "older" Done features carry today's timestamps.
