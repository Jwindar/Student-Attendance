# Operating Rollbook

## Before publishing a copy

The repository owner checks the Git history, tracked files and release bundle for private records, secrets, backups and copied deployment IDs. Keep the placeholder database ID in the public template. Never publish an installed copy with local bindings. Update the installation link when the repository owner or name changes. Keep public links private to their intended recipients. If a connection drops after a save, refresh Sharing and choose Copy link. Use Replace link to invalidate a previous URL or Unshare to disable it. Individual lookup uses the student ID and surname recorded for that semester.

On a separate authorized test account, use the [Cloudflare installation flow](https://developers.cloudflare.com/workers/platform/deploy-buttons/). Select a fresh repository, Worker and D1 database. Check the DB binding and private BOOTSTRAP_SECRET prompt. Generate a long random secret with a password manager. Decline paid resources. Confirm the build runs npm run build and deployment runs npm run deploy. Deployment applies numbered migrations to the bound remote database in order before uploading the Worker. Never run the deployment script against a live installation for a rehearsal.

On first load, the administrator enters that secret, their name and ID and a unique password of at least 15 characters. Remove the bootstrap secret after setup. Create a second trusted administrator. Disable departing staff immediately and review group restrictions before every term. Verify that the second installation rejects the first one's staff sessions and links.

## Daily operation

- The attendance lead checks the time zone, non-overlapping CSV windows and rates before creating events. Corrections after posting require a reason and a fresh review. Review history before restoring. A restore cannot undo cash.
- The treasurer reconciles collected cash to receipt references daily. Reverse an incorrect receipt and enter its replacement. Review individual credits before collecting a remaining balance.
- The department owner disables unnecessary public links, locks completed terms and archives them without deleting records. Retain each semester and its recoverable backups for at least 24 months after closing. Review storage, backups and provider access during school breaks.
- If changes fail, pause data entry. Check connectivity and service quotas. Check the sheet, ledger or version history before submitting another transaction. Never assume a timed-out payment failed.

## Backup and recovery drill

The department owner and one designated deputy are responsible for backups. Pause edits and choose Settings → Backup and recovery after each event, collection period and term close, and before upgrades. Restart the download if the data changed. Verify a non-empty .rollbook file. Keep two encrypted copies in different private locations and the passphrase in a separate password manager. Test recovery at least once per semester and before migrating an installation.

1. Use an isolated machine and an empty database matching the source schema. Keep sharing off. Use the same release and apply all migrations in filename order. Create a fresh installation administrator **before** importing the backup. Historical staff entries are inactive and do not provide access. Keep private SQL and backups outside the Git tree.
2. Supply the passphrase privately through the ROLLBOOK_BACKUP_PASSWORD environment variable. Run `node scripts/recover.mjs <encrypted-file> <new-private-sql-file>`. Clear the variable immediately. The resulting SQL contains private plaintext.
3. Inspect the recovered tables and import only into an isolated clean destination. Check foreign keys, revision counts, sample checkbox history, group totals, allocations and reversals. Verify a locked term and one carried balance. The new owner setup adds one bootstrap revision and its account change. Recovery appends earlier setup entries to that scope without reusing the new owner’s sequence number. Compare the ledger with the source's final export and receipt book.
4. Recreate staff access under owner control. Reissue public links only after approval. Remove private temporary plaintext securely according to department policy.

## Upgrade and rollback

Record the deployed commit, database identity and migration list. Rehearse upgrades on a separate restored copy. Keep writes paused during migration and smoke testing. If the application fails and its schema remains compatible, restore the previous Worker build. Otherwise restore the pre-upgrade backup into a separate database, validate it, reconcile any intervening transactions and switch the binding only with the owner's authorization. Preserve the failed database until reconciliation is complete. Never run destructive rollback SQL on the only copy.
