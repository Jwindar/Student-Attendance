# Rollbook · Student Attendance

An open-source attendance book for a department. Manage event-day checkboxes, semester rosters, missed-check charges and payments. One installation serves one department. It uses a TypeScript Cloudflare Worker, static assets and one private D1 database. No live deployment or GitHub push is required for development.

## Install a separate copy

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/Jwindar/Student-Attendance) is prepared for publication at the indicated address. Fork maintainers should update the link. The hosted workflow is pending rehearsal.

Check that setup creates a **new** D1 database bound as DB. Set BOOTSTRAP_SECRET to a unique, privately saved random value of at least 16 characters. Review the build and deploy commands before authorizing. The deploy script applies remote migrations before publishing. Follow the [operations guide](docs/operations.md) before first use. See [Cloudflare’s setup guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/).

## Run locally

Use Node.js 22.19 or a compatible newer LTS and npm. From the project folder run:

    npm ci --legacy-peer-deps
    npm run setup:local
    npm run migrate
    npm run dev

On Windows use npm.cmd if PowerShell blocks npm.ps1. The setup:local command creates a private .dev.vars file at the project root. It preserves existing files. Copy only the value after BOOTSTRAP_SECRET= into the first administrator form. Keep this file out of Git. Open the local URL printed by Wrangler, use the setup secret once and choose an administrator ID and a password of at least 15 characters. Sign in with ID and password thereafter. The local database is under .wrangler. Keep backups outside the repository.

Visit /demo on the same origin for a fictional, in-memory practice sheet. It resets on refresh. The installation starts empty and sharing is disabled.

## Start a semester

1. Configure department, timezone and CSV windows in Settings. Each window includes its start and excludes its end.
2. Create an academic year and semester. Select a group in Roster and add students individually or paste tab-separated ID, surname, given names and optional middle initial without headers. Preserve leading zeros. Assign officers to Officers only.
3. Create the event. Choose AM, PM or both, optional uniform, and verify student and officer amounts independently. Open attendance to fix the eligible roster.
4. Check the boxes manually or review a CSV import. Review missed checks and charges before finalizing. Fines reflect current-term posted charges. Summary separates payments and transferred obligations.
5. Before locking the source semester, choose Semesters → New semester → Copy a previous semester. For a new academic year, promote years 1–3 and check only confirmed graduates. Unchecked fourth years continue in Fourth Year or Officers. Carrying an unpaid balance is a separate choice. Graduates can appear in Summary without attendance rows.
6. Restrict staff roles and group access. Preview sharing before enabling a link. Keep lookup codes private. Use fictitious data for testing.

## Verification

- npm run check — server and browser type checks.
- npm run test:browser — isolated browser rehearsal using installed Chrome.
- npm run build — browser production bundle.
- npm test — Workers compatibility suite.
- npx vitest run --config vitest.local.ts — local SQLite regression suite.
- node --experimental-strip-types --test scripts/recovery.test.mjs — backup encryption round trip.

## Release status

Development build. Check the [release checklist](docs/acceptance.md) and [deployment and release requirements](docs/Open-Source-Deployment.md) before entering real records. Free-tier capacity and retention are design targets. Confirm them for your workload and keep independent backups. QR scanning is deferred. A QR name alone will never authorize a write.

[Design](Attendance-Planning.md) · [Implementation plan](docs/superpowers/plans/2026-12-20-attendance-web-app.md) · [MIT License](LICENSE) · Copyright (c) 2026 Jwindar
