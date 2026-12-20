# Rollbook · Student Attendance

An open-source attendance book for a department. Manage event-day checkboxes, semester rosters, missed-check charges and payments. One installation serves one department. It uses a TypeScript Cloudflare Worker, static assets and one private D1 database. No live deployment or GitHub push is required for development.

## Run locally

Use Node.js 22.19 or a compatible newer LTS and npm. From the project folder run:

    npm ci --legacy-peer-deps
    npm run migrate
    npm run dev

On Windows use npm.cmd if PowerShell blocks npm.ps1. Before the first launch create a private .dev.vars file at the project root. Set BOOTSTRAP_SECRET to a long random value known only to the installer. Keep this file out of Git. Open the local URL printed by Wrangler, use the setup secret once and choose an administrator ID and a password of at least 15 characters. Sign in with ID and password thereafter. The local database is under .wrangler. Keep backups outside the repository.

Visit /demo on the same origin for a fictional, in-memory practice sheet. It resets on refresh. The installation starts empty and sharing is disabled.

## Start a semester

1. Configure department, timezone and CSV windows in Settings. Each window includes its start and excludes its end.
2. Create an academic year and semester. Select a group in Roster and add students individually or paste tab-separated ID, surname, given names and optional middle initial without headers. Preserve leading zeros. Assign officers to Officers only.
3. Create the event. Choose AM, PM or both, optional uniform, and verify student and officer amounts independently. Open attendance to fix the eligible roster.
4. Check the boxes manually or review a CSV import. Review missed checks and charges before finalizing. Fines reflect current-term posted charges. Summary separates payments and transferred obligations.
5. Restrict staff roles and group access. Preview sharing before enabling a link. Keep lookup codes private. Use fictitious data for testing.

## Verification

- npm run check — server type checks.
- npm run build — browser production bundle.
- npm test — Workers compatibility suite.
- npx vitest run --config vitest.local.ts — local SQLite regression suite.
- node --experimental-strip-types --test scripts/recovery.test.mjs — backup encryption round trip.

## Release status

Development build. Check [deployment and release requirements](docs/Open-Source-Deployment.md) before entering real records. Free-tier capacity and retention are design targets. Confirm them for your workload and keep independent backups. QR scanning is deferred. A QR name alone will never authorize a write.

[Design](Attendance-Planning.md) · [Implementation plan](docs/superpowers/plans/2026-12-20-attendance-web-app.md) · [MIT License](LICENSE) · Copyright (c) 2026 Jwindar
