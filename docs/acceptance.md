# Release checklist

**Decision — keep this build local pending a hosted rehearsal.** The automated checks use invented data in disposable databases. They never publish the project.

## Local gates

Run from the repository root after installing the locked dependencies. Require every command to exit successfully.

| Command | Acceptance criteria |
| --- | --- |
| npm run check | Both client and server pass strict TypeScript checks. |
| npm test -- --maxWorkers=1 | Local Workers and D1 migrations, authorization, transaction and report tests pass. |
| npx vitest run --config vitest.local.ts | The same business rules pass against a fresh SQLite database. |
| npm run test:browser | Chrome on desktop and at phone width completes the practice, wide sheet, rollover and full semester workflows. All browser requests use an intercepted test origin. |
| node --experimental-strip-types --test scripts/recovery.test.mjs | Correct key restores data, wrong keys and changed files fail. Initial owner setup survives recovery. |

Review the semester rehearsal for a repeated import, payment correction, rollover, mixed fourth-year graduation decisions, a revoked read-only link and a backup restored into an isolated database. Review the 300-person event for 280 students and 20 officers, 1,500 individual charges and a ₱62,000 total after a retry. Check credits separately from unpaid balances.

## Required before real records

- The maintainer rehearses the installation link from an independent GitHub account, with a renamed repository, fresh database, independent secret and no paid resources. Test first setup, restart, upgrade and rollback using [operations](operations.md).
- Measure login and bulk-operation CPU, D1 reads, writes, statement size and storage on the intended free plan. Confirm a 24-month retention budget including history, archived terms and independent backups. Local tests do not verify provider quotas or uptime.
- The department owner checks real CSV headers, timezone and cutoff windows with anonymized samples. Verify concurrent device edits, connection loss, physical phone input, print pagination, and link revocation across browsers. Exclude sharing URLs from operator logs.
- The treasurer compares printed and spreadsheet totals with the receipt ledger. Restore a backup on a separate staging installation and compare the counts and balances. Stop release for any scope leak, lost change, wrong balance or failed recovery.

Record the tested revision, installation date and owner approval privately. The QR scanner remains a separate future phase.
