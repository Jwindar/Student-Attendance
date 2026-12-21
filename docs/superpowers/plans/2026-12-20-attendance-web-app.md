# Computer Engineering Attendance Web App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a responsive semester attendance book with auditable fines, collections and revocable sharing, ready to accept confirmed name-only QR scans later.

**Architecture:** Cloudflare Workers serves static assets and a same-origin TypeScript API backed by one D1 database per installation. Browser controls call the same transactional application services that a later mobile client can use. Keep camera decoding outside attendance and keep posted money independent from editable checkboxes.

**Tech Stack:** GitHub, TypeScript, Cloudflare Workers Free with static assets, D1 Free, Wrangler, Vite, Vitest with Workers integration and Playwright. Generate XLSX and PDF in the browser from authorized data. Pin compatible versions at implementation.

**Spec:** [Attendance-Planning.md](../../../Attendance-Planning.md) • 20 December 2026. Keep both documents together. All implementation paths below start at the future repository root. This document is a plan only.

## Global Constraints

- Login uses ID number and password only. Preserve leading zeros. Keep student identity and staff permissions separate.
- Each academic year and semester owns its rosters, events, attendance, charges, payments, history, links and summary.
- Freeze names and date headers. Fines is always the last column, immediately after the last enabled checkpoint, or after names with zero events.
- AM only, PM only or both. Use identical styling for both sessions. Disabled sessions have no placeholders, import or scan targets, missing checks or charges.
- One click, tap or Space toggles checked and unchecked. Unchecked means pending until finalization. No late category, event templates, status colors or sheet-wide present command.
- Student ₱25 and officer ₱50 per missed check, uniform ₱100 for either. Permit zero and reject negative rates. No ₱300 ceiling. Capture rates per day.
- Each semester starts unshared. Never expose edit history, staff credentials or a different term through a link.
- **QR contents:** the person’s name only. No year, student ID, officer designation or checkpoint is encoded. Camera scanning is a later phase.

## Review Focus

| Risk | Required result | Test task |
|---|---|---|
| Same name across two groups, one restricted | No automatic write or disclosure of hidden names | 4, Q2 |
| Two editors save opposite values or retry after a lost response | No silent overwrite or duplicate change | 6 |
| Timestamp exactly on a boundary for a disabled session | No reassignment to an enabled period | 8 |
| A paid event is corrected after its debt moved forward | One signed adjustment, preserved receipts and visible credit | 11 |
| Previously opened public URL after revocation or term switch | No new data from revoked links or other terms | 13 |

---

## Delivery order and decisions

Run tasks 1–14 in order. Each stage ends with a usable workflow. Stage A covers access and enrollment (1–4), B covers the sheet and assessments (5–7), C covers imports and history (8–9), D covers money and reports (10–12), E covers sharing and release (13–14). Q1–Q3 are explicitly deferred. No mobile app, scanner library, camera permission, offline writes or online payment processing in the first release.

**Proposed defaults to verify during review.** Use a single department, configured local time zone, inclusive window starts and exclusive ends. Allow once-per-day pricing as an optional alternative. An admin opens, finalizes and reopens a day. A reopened day keeps its last posted charges until refinalized. Carryover is opt-in, oldest debt first. Public payment details start hidden. Roster and cutoff examples in tests are synthetic.

### Cloudflare implementation requirements

- Task 1: establish the local test runner before running the first failing behavior test. Use D1 atomic batches with version preconditions that abort the whole batch on a conflict. Test a stale update midway through a batch and require zero partial records. For large imports and financial operations stage bounded chunks under a private operation ID, verify the complete manifest and versions, then publish one committed revision atomically. Never expose staged data. Test resume after interruption.
- Task 2: benchmark secure password verification on the deployed Free runtime. If it exceeds the CPU budget, stop and review authentication options before proceeding. Never lower password protection to pass a quota test.
- Tasks 6–13: use indexed incremental reads, paginated exports and compact edit history. Keep imports, authorization and monetary calculations server-validated. Display explicit retry states on quota errors.
- Task 14: use the linked deployment plan for both enrollment scenarios, independent installs, migration testing and encrypted backup recovery. Add Playwright tests in e2e/semester.spec.ts and run npx playwright test after npm test. Require zero failures in both suites. Verify a fresh installation and upgrades from a separate GitHub account without a terminal. Record actual resource usage and backup reconciliation in docs/acceptance.md. No paid dependencies or services.

### File map

Each feature package at the repository root contains model types, server services and request handlers. Register routes in src/index.ts. Keep numbered D1 schema migrations under migrations/. Vite bundles templates and static assets into dist/. Define npm test as the noninteractive Vitest suite. Use local D1 bindings and synthetic data.

| Package | Responsibility |
|---|---|
| core, accounts | App configuration, request identity, authorization, audit and retry records |
| terms, rosters | Term lifecycle, people, historical memberships and name comparison |
| events, attendance | Daily settings, eligibility, grid, cell commands and concurrency |
| billing, collections_app | Assessments, obligation ownership, allocation and reversals |
| imports, history | Preview batches, historical projection, undo and restoration |
| reports, sharing | Restricted summaries, exports and public projections |
| scanner | Later client adapter only. No release-one routes. |

### Data and service contracts

Use UUIDs for internal keys, text for ID numbers, UTC instants for saved actions and local calendar dates for events. Store PHP amounts in integer centavos. Display ₱ with up to two decimal places. A student number can be corrected without changing historical references. Scope all related keys to their term and reject cross-term relationships.

| Record | Integrity rule |
|---|---|
| Account, RoleGrant, Session | Unique login ID. Explicit permission denial wins. Group grants also restrict reads. |
| Term, Person, Membership | Unique academic year plus semester, at most one active term, unique student number, unique term/person membership. Keep year and officer flag separately. |
| EventDay, Checkpoint, Eligibility | Stable day ID even if names repeat. Unique day/kind and day/person. Save the eligible group at creation and apply the current rates at finalization. |
| Cell, Revision, Change | Unique eligibility/checkpoint. Missing cell reads unchecked at version zero. Immutable changes include old/new values and stable references. |
| Charge, Adjustment, CarryLink | One obligation per day/person/component. Component is a checkpoint or flat attendance. Chain carry links to the same obligation once per destination. |
| Receipt, Allocation, Reversal | Preserve collection term, actor, reference, time and amount. Allocation totals equal receipt. One full reversal per receipt. |
| Share | Independent term/mode grants. Store a digest for validation and the active token for staff to copy. Clear the token on revocation. A rotated grant cannot revive an old URL. |

**API notation.** All staff paths below begin /api/v1. T, G, D, P, C and R denote term, group, day, person, checkpoint and revision. Context means authenticated actor plus selected term, checked server-side. Every write carries a unique request key and expected resource version. A receipt of success returns the saved resource ID, version and revision ID. A preview returns a short-lived actor-bound token, affected counts, exclusions and exact monetary differences where applicable. Confirmation rechecks permissions, versions and locks inside the transaction. Return 403 for forbidden staff operations, 404 for inaccessible public resources, 409 for stale state and 422 for invalid input. Repeated identical requests return the original authorized result. Reject key reuse with different input.

**Verification convention.** All commands are for future execution. Use an isolated local D1 test database and synthetic records. Each named scenario below specifies the assertions in prose to keep planning code-free. For each commit, stage only named files, package registration, related migrations and tests. Review the staged diff first.

### Task 1. Transactional records and retries

**Files** — package.json, wrangler.jsonc, vite.config.ts, vitest.config.ts, src/index.ts, migrations/0001_core.sql, core/models.ts, core/services.ts, templates/base.html. Test in core/tests/test_workflow.test.ts.

**Interfaces** — Internal record(actor, scope, request key, payload digest, changes) → revision ID. Scope can be department-wide before a term exists.

- [ ] Write test_atomic_revision: a failed mutation leaves zero changes. Retry a successful request twice and expect one revision. A different payload under that key conflicts.
- [ ] Run `npm test -- core/tests/test_workflow.test.ts -t test_atomic_revision`. Expect failure on the missing behavior.
- [ ] Bootstrap project and test dependencies, database migrations and shared page shell. Write revision and changes in the same transaction as business data. Serialize revision order per scope. Exclude credentials, raw imports and public link tokens.
- [ ] Run `npm test -- core/tests/test_workflow.test.ts -t test_atomic_revision` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Transactional records and retries”.

### Task 2. ID login and permission controls

**Files** — accounts/models.ts, accounts/services.ts, accounts/views.ts, templates/accounts.html. Test in accounts/tests/test_workflow.test.ts.

**Interfaces** — POST /sessions with text ID and password → session. authorize(context, action, group) → allow or deny. POST /accounts and PATCH /accounts/{id} → saved account.

- [ ] Write test_limited_officer: ID 0017 signs in, cannot access another group or payment endpoint. Revoking access ends active access. A disabled author remains named in history.
- [ ] Run `npm test -- accounts/tests/test_workflow.test.ts -t test_limited_officer`. Expect failure on the missing behavior.
- [ ] Require a private one-use Cloudflare setup secret for the first admin and close setup atomically. Test competing first-admin requests. Use a maintained Workers-compatible password hashing library, CSRF protection, secure sessions and login throttling. Add logout, admin password reset, enable/disable and multiple admins. Protect last active admin. Map admin to all actions, attendance officer to assigned attendance read/write/import, treasurer to attendance read and finance, viewer to scoped read. Allow overrides including roster management. Reserve restoration for admins.
- [ ] Run `npm test -- accounts/tests/test_workflow.test.ts -t test_limited_officer` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “ID login and permission controls”.

### Task 3. Term selector and lifecycle

**Files** — terms/models.ts, terms/services.ts, terms/views.ts, templates/terms.html. Test in terms/tests/test_workflow.test.ts.

**Interfaces** — POST /terms with year, semester and active flag → T. POST /terms/T/state with action and reason → updated state. writable(T) → permission or conflict.

- [ ] Write test_term_isolation: switching active terms leaves the old records intact. Duplicate term creation fails. Locked and archived terms reject direct edits. Unlock without reason fails.
- [ ] Run `npm test -- terms/tests/test_workflow.test.ts -t test_term_isolation`. Expect failure on the missing behavior.
- [ ] Add year/semester picker, active default, blank term wizard and explicit lock, unlock, archive and unarchive transitions. Require reasons to reverse restrictions. Keep access revocation possible on read-only terms.
- [ ] Run `npm test -- terms/tests/test_workflow.test.ts -t test_term_isolation` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Term selector and lifecycle”.

### Task 4. Roster management and QR-ready identity

**Files** — rosters/models.ts, rosters/services.ts, rosters/names.ts, rosters/views.ts, templates/roster.html. Test in rosters/tests/test_workflow.test.ts.

**Interfaces** — POST /terms/T/roster/preview then /confirm → memberships. name_keys(person) → set of normalized strings. candidate_count(T, name) → internal count only.

- [ ] Write test_distinct_people: paste 0017 and 0018 with identical names in separate groups. Count two names, reject duplicate 0017, preserve suffixes and accents. Reassign one officer and expect one officer row and one summary identity.
- [ ] Run `npm test -- rosters/tests/test_workflow.test.ts -t test_distinct_people`. Expect failure on the missing behavior.
- [ ] Support single entry and tab-separated ID, surname, given names, optional middle initial. Preview missing fields and duplicates. Keep stable person IDs and versioned display names. Add copy, promote, retain/reassign officers and fourth-year exceptions to the wizard. Copy no events, checks, shares or receipts. Generate exact given-first and surname-comma-first keys, normalize Unicode, case and whitespace. Never merge by name.
- [ ] Run `npm test -- rosters/tests/test_workflow.test.ts -t test_distinct_people` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Roster management and QR-ready identity”.

### Task 5. Day setup and eligibility

**Files** — events/models.ts, events/services.ts, events/views.ts, templates/events.html. Test in events/tests/test_workflow.test.ts.

**Interfaces** — POST /terms/T/days with date, title, groups, sessions, uniform, mode and rates → D. POST /days/D/open → eligibility snapshot.

- [ ] Write test_session_matrix: verify 2, 2 and 4 time checks for AM, PM and both. Uniform adds one. Changing settings leaves saved days intact. Reject negative rates and overlapping windows.
- [ ] Run `npm test -- events/tests/test_workflow.test.ts -t test_session_matrix`. Expect failure on the missing behavior.
- [ ] Add General Settings for zone, windows and defaults. Create one day per event date. Show independent editable student and officer rates and maximum totals. Require at least one session. Open on creation and fix the date, groups, sessions and uniform option. Keep the name and pricing editable until finalization. Require a reason and impact preview to change eligibility. Preserve historical checkpoint IDs and prevent removal of populated checks without review.
- [ ] Run `npm test -- events/tests/test_workflow.test.ts -t test_session_matrix` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Day setup and eligibility”.

### Task 6. Responsive grid and concurrent edits

**Files** — attendance/models.ts, attendance/services.ts, attendance/views.ts, templates/sheet.html, static/sheet.js, static/sheet.css. Test in attendance/tests/test_workflow.test.ts.

**Interfaces** — GET /terms/T/groups/G/sheet?since=R → headers, rows, totals and revision. save_checks(context, D, list of P/C/desired value/reason/version, source, key) → saved versions. POST /days/D/checks uses manual source.

- [ ] Write test_two_browsers: two edits at version zero yield one save and one conflict. Retry the winner with the same key. Expect one edit. Verify empty group total ₱0, sticky headers, PM-only pair and final Fines after Uniform.
- [ ] Run `npm test -- attendance/tests/test_workflow.test.ts -t test_two_browsers`. Expect failure on the missing behavior.
- [ ] Render five roster tabs and Summary. Use the four-row merged heading layout in the spec. Support keyboard, touch, search, pending filter, counts, range preview and single-checkpoint phone view. Permit checked, unchecked and reasoned excuse via menu. Enforce eligibility and permissions per cell. Save desired values, never blind toggles. Fetch indexed deltas on focus and every 15 seconds during active editing only. Pause when hidden or idle. Display saving, saved, retry and conflict states.
- [ ] Run `npm test -- attendance/tests/test_workflow.test.ts -t test_two_browsers` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Responsive grid and concurrent edits”.

### Task 7. Finalization and rate changes

**Files** — billing/models.ts, billing/services.ts, billing/views.ts, templates/finalize.html. Test in billing/tests/test_workflow.test.ts.

**Interfaces** — assess(D, P) → amounts by component. POST /days/D/finalize/preview then /confirm → posted deltas. POST /days/D/reopen requires reason.

- [ ] Write test_rate_matrix: default all missed ₱200/₱300 including uniform, single session ₱50/₱100 without. Four ₱250 misses yield ₱1,000 or flat ₱250. Excused and ineligible checks add zero. Double confirmation posts once.
- [ ] Run `npm test -- billing/tests/test_workflow.test.ts -t test_rate_matrix`. Expect failure on the missing behavior.
- [ ] Preview missing checks, affected people and group amounts. Guard the day version in the atomic batch posting differences between assessed and posted components. Charge uniform independently. Events open on creation. Exclude pending checks. Retain old totals on reopen. Show posted current-term charges per row and group, independent of collections.
- [ ] Run `npm test -- billing/tests/test_workflow.test.ts -t test_rate_matrix` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Finalization and rate changes”.

### Task 8. CSV preview, apply and batch reversal

**Files** — imports/models.ts, imports/services.ts, imports/views.ts, templates/import.html. Test in imports/tests/test_workflow.test.ts.

**Interfaces** — POST /days/D/imports/preview with CSV and mapping → classified rows and token. POST /days/D/imports/confirm → batch revision. POST /imports/R/undo → restored and skipped counts.

- [ ] Write test_cutoff_edges: synthetic 08:00–10:00 and 10:00–12:00 map 10:00 to OUT. A disabled PM window stays excluded. Repeat import adds zero edits. Undo skips a later manual edit.
- [ ] Run `npm test -- imports/tests/test_workflow.test.ts -t test_cutoff_edges`. Expect failure on the missing behavior.
- [ ] Map text IDs and timestamps or separate date/time. Reject ambiguous formats and wrong local dates. Classify unknown IDs, invalid, outside, restricted, duplicate and manually edited cells. Confirm eligible rows through save_checks in one revision. Never infer uniform. Recheck versions. Undo only unchanged batch-owned cells and retain history.
- [ ] Run `npm test -- imports/tests/test_workflow.test.ts -t test_cutoff_edges` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “CSV preview, apply and batch reversal”.

### Task 9. Timeline, comparison and restoration

**Files** — history/services.ts, history/views.ts, templates/history.html, static/history.js. Test in history/tests/test_workflow.test.ts.

**Interfaces** — GET /terms/T/groups/G/history?at=R → read-only projection and diff. POST /history/R/restore/preview then /confirm → new revision. POST /history/R/undo → authorized own edit reversal.

- [ ] Write test_restore_safe: change a rate and membership, then preview an older revision. Flag both. Reject a stale preview. Confirm eligible edits only and retain original versions.
- [ ] Run `npm test -- history/tests/test_workflow.test.ts -t test_restore_safe`. Expect failure on the missing behavior.
- [ ] Reconstruct roster, headings, checks and posted fines from ordered historical changes. Build dated right sidebar with editor names, current marker, expandable edits, collapsed unchanged rows, full view and next/previous change. Add cell details and audit filters. Require admin, reason and matching IDs for restoration. Skip incompatible cells. Require reopening finalized days first. Reuse save_checks and defer money changes to refinalization.
- [ ] Run `npm test -- history/tests/test_workflow.test.ts -t test_restore_safe` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Timeline, comparison and restoration”.

### Task 10. Payments and corrections

**Files** — collections_app/models.ts, collections_app/services.ts, collections_app/views.ts, templates/payments.html. Test in collections_app/tests/test_workflow.test.ts.

**Interfaces** — POST /terms/T/people/P/receipts with amount, collection time and reference → receipt and allocations. POST /receipts/{id}/reverse with reason → linked reversal.

- [ ] Write test_payment_race: two simultaneous ₱150 payments against ₱200 allow only one. Retry preserves one receipt. Reversal restores ₱200 once. Restoring attendance leaves receipts unchanged.
- [ ] Run `npm test -- collections_app/tests/test_workflow.test.ts -t test_payment_race`. Expect failure on the missing behavior.
- [ ] Guard obligation versions and balances atomically. Allocate positive payments oldest due first, then by stable ID. Reject excess amounts. Record collector from session. Show transaction history, outstanding and credits. Correct errors by reversal and replacement. Never edit cash entries in place.
- [ ] Run `npm test -- collections_app/tests/test_workflow.test.ts -t test_payment_race` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Payments and corrections”.

### Task 11. Semester rollover and debt reconciliation

**Files** — terms/rollover.ts, terms/views.ts, collections_app/services.ts, templates/rollover.html. Test in terms/tests/test_workflow.test.ts.

**Interfaces** — POST /terms/T/rollover/preview then /confirm with target term, roster choices and debt selections → new term plus opening balances.

- [ ] Write test_linked_debt: ₱200 carried plus ₱350 new less ₱150 paid leaves ₱400, including ₱50 old. Reduce old assessment to ₱100 after authorized reopening. Expect ₱50 credit against that obligation and ₱150 cash unchanged.
- [ ] Run `npm test -- terms/tests/test_workflow.test.ts -t test_linked_debt`. Expect failure on the missing behavior.
- [ ] Extend the term wizard with opt-in debt transfer and summary-only graduates. Conditionally update selected original obligations by version and assign one collection term at a time. Exclude transferred debt from old collectible totals. Preserve opening and closing snapshots. Propagate later corrections as linked signed adjustments. Show credits separately pending admin review. Prevent duplicate or circular transfers.
- [ ] Run `npm test -- terms/tests/test_workflow.test.ts -t test_linked_debt` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Semester rollover and debt reconciliation”.

### Task 12. Summary and downloads

**Files** — reports/services.ts, reports/views.ts, templates/summary.html, reports/exports.ts. Test in reports/tests/test_workflow.test.ts.

**Interfaces** — GET /terms/T/summary with permitted group filter → people, group and department totals. GET /terms/T/export with format and report → scoped XLSX or PDF.

- [ ] Write test_reconcile: an officer appears once. With ₱200 opening, ₱350 charges and ₱150 paid, both files show ₱400 outstanding and ₱150 collected. A restricted user cannot request department totals.
- [ ] Run `npm test -- reports/tests/test_workflow.test.ts -t test_reconcile`. Expect failure on the missing behavior.
- [ ] Derive totals from signed entries. Separate opening, charges, adjustments, payments, credit and due. Report cash by collection term net of reversals. Keep summary-only debtors separate. Export attendance and summaries with repeated print headers, literal text cells and currency formatting.
- [ ] Run `npm test -- reports/tests/test_workflow.test.ts -t test_reconcile` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Summary and downloads”.

### Task 13. Revocable public access

**Files** — sharing/models.ts, sharing/services.ts, sharing/views.ts, templates/share_settings.html, templates/public.html. Test in sharing/tests/test_workflow.test.ts.

**Interfaces** — POST /terms/T/shares → mode-specific URL. POST /shares/{id}/rotate or /revoke → replacement or disabled. Public GET /s/{token} and POST /s/{token}/lookup accept no term override.

- [ ] Write test_public_scope: verify both modes, invalid ID/code, hidden payment fields absent from response bodies, revoked and rotated URLs, changed active semester and attempted cross-term reads.
- [ ] Run `npm test -- sharing/tests/test_workflow.test.ts -t test_public_scope`. Expect failure on the missing behavior.
- [ ] Start disabled. Offer individual lookup by default and optional whole-sheet sharing. Match student ID and surname within the shared semester. Only finalized events appear. Rate-limit lookup with generic errors. Preview the exact public projection. Whitelist display name, group, checks and current fines. Optional payments expose only term totals per person. Never emit prior details, IDs, audit or edit routes. Revalidate each request, avoid caching and redact tokens in logs.
- [ ] Run `npm test -- sharing/tests/test_workflow.test.ts -t test_public_scope` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Revocable public access”.

### Task 14. Department rehearsal and release decision

**Files** — tests/test_rehearsal.test.ts, docs/operations.md, docs/acceptance.md, wrangler.jsonc, core/backups.ts, tests/deploy.test.ts. Test in tests/test_rehearsal.test.ts.

**Interfaces** — Consumes all staff and public routes. Produces a signed-off rehearsal checklist and recovery procedure.

- [ ] Write test_full_semester: desktop and phone users process one event, repeat a CSV, correct a paid event, export totals, roll forward and revoke a link. Restore a backup into isolated staging and compare ledger and revision counts.
- [ ] Run `npm test -- tests/test_rehearsal.test.ts -t test_full_semester`. Expect failure on the missing behavior.
- [ ] Use synthetic data on HTTPS staging. Check keyboard and touch at 390px and 1366px, concurrent editors, retry after interruption, session expiry, cross-role denial and long horizontal sheets. Document deployment configuration, migration order, backup owner, restore drill and rollback. Block release on wrong totals, lost edits, scope leaks or failed recovery. Production deployment requires separate authorization.
- [ ] Run `npm test -- tests/test_rehearsal.test.ts -t test_full_semester` again. Expect one pass.
- [ ] Run `npm test`. Expect zero failures.
- [ ] Commit the reviewed task as “Department rehearsal and release decision”.

## Future QR phase • excluded from release one

**Q1. Capture and checkpoint selection.** Later files: templates/scanner.html, static/scanner.js and scanner/tests/test_capture.test.ts. An authorized operator chooses an open event and one enabled IN or OUT. Keep that selection visible across scans. Decode locally to text, discard frames and allow manual search when access fails. Test a PM-only event, a blocked camera and repeated frames. Never advance automatically to OUT. Choose the decoder only after testing actual department QR samples.

**Q2. Name resolution.** Later files: scanner/services.ts, scanner/views.ts and scanner/tests/test_match.test.ts. POST /api/v1/days/D/scan-preview accepts C and decoded name. Query the entire term using Task 4 before applying group visibility. Return a short-lived confirmation reference for a unique eligible person, or a review outcome. A name cannot prove identity. Require staff confirmation even for one result. For identical names require an independent detail such as student ID. Refer restricted collisions to an admin without returning hidden candidates. No fuzzy automatic matches. Test two identical names across groups, a suffix, accents, spacing, an officer and an unknown name. Preview must write zero attendance records.

**Q3. Confirmation.** Later files: scanner/services.ts, scanner/views.ts and scanner/tests/test_confirm.test.ts. POST /api/v1/days/D/scan-confirm consumes the actor-bound reference. Recheck candidate uniqueness or verified disambiguation, eligibility, permission, checkpoint and cell version. Use Task 6 with desired checked and server-assigned QR source. Repeating a check returns “Already checked” with zero extra revisions. Reject an expired reference, revoked access, an excuse, a locked semester or a finalized day. Verify manual, import and QR changes share the same timeline.

For each later task, write the listed cases first, run its test file with npm test --, confirm failure, implement, rerun for zero failures and commit separately. A native client can reuse the same preview and confirmation contracts.

## Review checklist and handoff

| Design section | Delivery evidence |
|---|---|
| 1. Sheet | Tasks 4–7, 14. Compare the merged headers and dynamic Fines column against the reference. |
| 2. Pricing and imports | Tasks 5–8. Reconcile both tariffs, disabled sessions and batch undo. |
| 3. History | Tasks 1, 6, 8–10. Reconstruct an old sheet and verify receipts survive. |
| 4. Terms and finance | Tasks 3–4, 7, 10–12. Reconcile every report before and after rollover. |
| 5. Accounts and sharing | Tasks 2, 13–14. Test direct requests as well as hidden controls. |
| 6. Web and QR | Tasks 4 and 6 establish shared identity and write contracts. Q1–Q3 remain deferred. |

**Review before implementation.** Review operating defaults and retain the MIT notice for Jwindar. During implementation obtain sample CSV headers and date formats, actual cutoff windows, time zone and hosting credentials through appropriate secure channels. Do not use real student data for initial tests. No code or tests have been run as part of writing this plan.

## Open-source and GitHub deployment plan

See [hosting options, setup and release checks](../../Open-Source-Deployment.md). GitHub, Cloudflare Workers and D1 Free are selected. Selected license: [MIT](https://opensource.org/license/mit). No deployment has been performed.

Current hosting requirement: zero recurring cost, easy GitHub deployment and at least 24 months of records per closed semester. See route D in the linked proposal. Use Cloudflare Workers with static assets and D1 Free. Verify capacity and recovery before live use.
