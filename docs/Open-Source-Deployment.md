# Open-source distribution and GitHub hosting

Selected hosting plan • 20 December 2026 • MIT selected • No live deployment

## Confirmed requirements and platform

The live service must cost zero, be easy to deploy from GitHub and retain each semester for at least 24 months after it closes, including school breaks. Retain archived terms without automatic deletion. 

**Selected route D — GitHub + Cloudflare Workers with static assets + D1 Free.** Use the [Deploy to Cloudflare button](https://developers.cloudflare.com/workers/platform/deploy-buttons/) to clone the repository, create a Worker and provision a separate D1 database for each installation. Include automatic schema migrations and a private, one-use owner setup step. Test a clean deployment and an update without terminal commands, billing upgrades, custom domains or paid add-ons. GitHub Pages remains optional for documentation.

This replaces Django and PostgreSQL. Replan the server in TypeScript using Workers and D1, keeping the responsive UI, permissions, ledger, public links and future QR contracts. During implementation, verify safe password authentication within CPU limits, atomic conditional writes and ledger updates under contention, and restartable batch processing. Use incremental sync only while active, indexed lookups, compact revision changes and browser-side report generation with authorized data. Avoid five-second background polling. Do not weaken authentication to fit a quota.

### Enrollment and acceptance targets

The department reports just under 300 students. Model 300 unique people for the baseline and run a second test with 400 to cover extra officers and growth. Count a student officer once. These are workload assumptions, never enrollment limits. Assume 20 full event days per semester and five checks per day. Test the following before using real records.

| Unique people | Checks per event | Four semesters | Four archived plus a fifth active |
|---|---:|---:|---:|
| 300 | 1,500 | 120,000 | 150,000 |
| 400 | 2,000 | 160,000 | 200,000 |

Count possible checkbox positions separately from physical writes. Test one busy day with 10 active editors, 300 public lookups, a full-day CSV, duplicate import, corrections, finalization, payments and report generation. Measure requests, reads, writes including indexes, CPU and storage with history. Repeat with 400 people. Retain 25% headroom under free quotas and verify the oldest term after backup restoration. Scale test days to actual calendars before release. Keep every semester for at least 24 months after closing and never automatically delete records to save space.

### Free capacity and retention tests

- Check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) before release. Baseline limits are 100,000 dynamic requests/day, 10 ms CPU/request, 500 MB per database, 5 million rows read/day and 100,000 rows written/day. Include indexes and history in measurements.

- Display quota warnings and reject unsaved changes visibly. Preserve data on limits. Never silently purge older semesters or switch to paid resources. If limits fail, revisit the architecture before launch.
- Seven-day point-in-time recovery is separate from live retention. Provide admin-only encrypted full backups after each event or collection day and at semester close, with reminders and a last-backup indicator. Keep two independent private copies outside GitHub and the host for at least 24 months. Do not back up active sessions or public access secrets. Test [export and recovery](https://developers.cloudflare.com/d1/best-practices/import-export-data/) on a fresh deployment and reconcile oldest-term checks, history, balances and receipts. Never rely on the free provider guaranteeing future pricing or availability.

## Installation and upgrades

1. Publish the source and deployment button on GitHub. GitHub Pages can optionally serve synthetic demos and guides. Never put private records, credentials or live API targets in a demo.
2. Use the button to create an independent repository, Worker and D1 database. The installer supplies a private setup secret via Cloudflare. Apply migrations before handling traffic. No terminal commands or billing upgrades should be necessary on the supported installation path.
3. Verify the secret during first-admin setup. Close setup atomically on success. Configure the department name, local zone and first semester. Start empty with sharing off.
4. Test an upgrade on the same D1 binding. Back up before migrations, check the oldest roster and totals after updating and rehearse recovery. Never apply unreviewed upstream updates to a live department.

Earlier alternatives included Django on Render, an external API with a GitHub Pages client and a static demo alone. The chosen route combines a single production origin and separate departmental storage within the free tier. A static demo alone cannot support shared records.

## Open-source release decisions

- Selected license: [MIT](https://opensource.org/license/mit). The root [LICENSE](../LICENSE) lists Jwindar as copyright holder for 2026. Preserve required third-party notices.
- Keep Computer Engineering as an example. Make the department name and local settings configurable per installation. Preserve the five roster groups and PHP billing rules for the first release. No central cross-school database.
- Future release files: README quick start, CONTRIBUTING.md, SECURITY.md with private reporting instructions, .gitignore, .env.example with placeholders, deployment and recovery guide, and sanitized issue templates. Review dependency and asset licenses.
- Keep attendance CSVs, names, IDs, real screenshots, private URLs, lookup codes, payment records, logs, exports, database dumps and environment secrets outside Git. Inspect tracked files, history, build artifacts and sample data before publication. Use synthetic fixtures in pull-request tests. Never grant untrusted builds deployment credentials.

## Changes to the implementation plan

| Existing task | Additional acceptance condition |
|---|---|
| 1. Configuration | Start two separate installations from one source. Confirm separate secrets, databases and no shared records. Reject missing production settings. |
| 2. Accounts | An unknown visitor cannot claim first admin. Two simultaneous valid setup requests produce one admin. Reusing setup fails. |
| 3–5. Settings and rosters | Configure department and first term without editing source. No demo names, shared links or accounts appear in production. |
| 6–12. Attendance and finances | Retain the original functional tests. Use fabricated data in public demos, screenshots and test output. Verify a restart preserves records. |
| 13. Sharing | Check one installation’s links against a second. Rotation and revocation must still work without republishing Pages. |
| 14. Release | Rehearse from a clean GitHub account and renamed copy. Verify working asset paths, install target, costs, independent admin, backup restore and upgrades. Record required clicks and any manual configuration. |
| Q1–Q3. Scanner | Later run camera capture over HTTPS on the live client. Preserve name-only matching, duplicate review and private authorization. |

**Release test:** A new maintainer can try the demo without an account and provision an isolated live installation using only the published instructions and provider screens. Check all demo network requests for production data. Verify no installation inherits the original department’s credentials, records, deployment target or public links.
