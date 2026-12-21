# Computer Engineering attendance and fines
## Product design and delivery roadmap • 20 December 2026

Planning only. This document records the department’s requirements and proposed defaults. It does not authorize implementation.

## 1. Everyday attendance

Keep the familiar spreadsheet. Select academic year and semester, then First Year, Second Year, Third Year, Fourth Year, Officers or Summary. Freeze names and date headers. Group columns by date, event, session and In/Out. Each student appears in one roster and once in Summary. Officers retain their year as metadata.

| New sheet | Fines |
|---|---:|
| Student A | ₱0 |
| Group total | ₱0 |

**After adding an event**

```text
┌────────────────┬───────────────────────────┬─────────┐
│                │        07/13/2026         │         │
│                ├───────────────────────────┤         │
│ Student name   │       Panagpasangbay      │  Fines  │
│                ├─────────────┬─────────────┤         │
│                │     AM      │     PM      │         │
│                ├──────┬──────┼──────┬──────┤         │
│                │  IN  │ OUT  │  IN  │ OUT  │         │
├────────────────┼──────┼──────┼──────┼──────┼─────────┤
│ Student A      │  ☑   │  ☑   │  ☑   │  ☑   │      ₱0 │
│ Student B      │  ☑   │  ☑   │  ☐   │  ☐   │     ₱50 │
├────────────────┼──────┴──────┴──────┴──────┼─────────┤
│ Group total    │                           │     ₱50 │
└────────────────┴───────────────────────────┴─────────┘
```

Use four centered header rows per event day. Merge the date across all enabled attendance columns and the event name across the same width beneath it. Each session spans its own IN and OUT pair. Use identical styling for both sessions. Distinguish them by labels and column borders alone. Keep all checkbox cells neutral. For AM-only or PM-only events, shrink the merged headings to two columns. When enabled, Uniform occupies its own full-height header immediately after that event’s last OUT. Repeat the entire block for each additional event.

| Event schedule | Columns under the date and event name |
|---|---|
| AM only | AM IN · AM OUT |
| PM only | PM IN · PM OUT |
| Full day | AM IN · AM OUT · PM IN · PM OUT |

Disabled sessions have no placeholders, import or scan targets, missing checks or charges. Optional Uniform and the final Fines column follow the same placement rules for every schedule.

The full-day example above shows a finalized event at ₱25 per missed student check with uniform disabled. Fines is always the last column, immediately after the last enabled checkpoint, or after names with zero events. Insert each event before it. Recalculate position after changes to sessions or uniform. Show a group total even on an empty roster. Fines shows current-term charges. Payments and prior balances live in Summary.

**Recommended checkbox rule.** One click, tap or Space toggles checked and unchecked. Checked means attended or met the uniform requirement. An unchecked box stays pending while the event is open. Finalization previews missing checks, people affected and exact charges by group before confirmation. Only then do unchecked required boxes incur fines. A second confirmation cannot charge twice. No late category or automatic late fee is assumed.

Keep exceptions out of the click cycle. An authorized editor can use a cell menu to excuse a student with a reason. Display a plain “Excused” label and exclude that charge. Omit disabled columns entirely. Students outside the event roster owe nothing. No color-coded attendance statuses, Mark all present command or event templates.

Support arrow keys, search by name or ID, unchecked-only filtering, checkpoint counts, touch-friendly single-checkpoint view and keyboard access to exceptions. Allow checking a selected range with preview and undo, without a sheet-wide present command. Autosave each change with visible saving, saved or retry feedback. Synchronize concurrent editors. For conflicting edits to one cell, show the latest saved value and ask the second editor to review before overwriting.

## 2. Events, pricing and CSV files

Admins create dated events with AM, PM or both. Enable uniform independently per event day. Store prices on the day, with independent overrides for every group type and checkpoint. A later change to defaults must leave previous events unchanged.

| Default charge | AM In | AM Out | PM In | PM Out | Uniform | All five missed |
|---|---:|---:|---:|---:|---:|---:|
| Student | ₱25 | ₱25 | ₱25 | ₱25 | ₱100 | ₱200 |
| Officer | ₱50 | ₱50 | ₱50 | ₱50 | ₱100 | ₱300 |

Officer attendance starts at twice the student rate. Uniform starts at ₱100 for both. A single session (AM only or PM only) without uniform costs at most ₱50 or ₱100 respectively at defaults. Permit zero and reject negative rates. Proposed default: select required groups (all by default) and freeze membership when attendance opens. Admins can correct eligibility with a logged reason and charge preview. Snapshot eligible members and rate categories for each date so later promotions or transfers cannot create retroactive charges.

### Event-day fine settings

The amounts above are defaults only. There is no ₱300 ceiling per person, event or day. On each event date, admins can edit the rate for each enabled IN, OUT and Uniform check separately for students and officers. Show the maximum charge for each group before saving. Never silently double a custom student amount. Show the officer rate explicitly. Changing one date leaves other dates and general defaults untouched.

General Assembly example assuming ₱250 per missed check, with uniform off and the student missing every required check:

| Active checks | Calculation | Student fine |
|---|---|---:|
| AM IN and OUT | 2 × ₱250 | ₱500 |
| AM and PM IN and OUT | 4 × ₱250 | ₱1,000 |

Proposed optional alternative for a single event-wide penalty: select “Once per event day” and enter the amount for each group. Charge it once if any required attendance check is missed at finalization, replacing the individual attendance charges. Four missed checks at a flat ₱250 still cost ₱250. Uniform remains separate. Display the charging rule and example total before confirmation. Keep per-check pricing as the default. Record rule and rate edits in history and require reopening for changes after finalization.

General Settings defines local time zone and nonoverlapping time windows for AM In, AM Out, PM In and PM Out. Proposed rule: include the start, exclude the end. At a shared boundary the later window wins. No assumed cutoff hours. Save the applicable windows with the event day. Outside-window records go to review, with no automatic penalty.

Select the target event and date. Map CSV columns to student ID and timestamp, accepting separate date and time fields. Show a sample and require unambiguous dates. Preserve leading zeros. Preview matched checks, duplicates, wrong dates, unknown IDs, disabled sessions, invalid times and existing manual decisions. Confirm only valid changes. Never infer uniform from a timestamp. Reimporting the same records adds no checks or fines. Save one reversible batch with editor and source. Preserve later edits on undo and list skipped conflicts.

## 3. Version history

Open History from the sheet. Replace editing controls with a read-only preview and a right-hand timeline modeled on the supplied Google Sheets reference.

| Sheet preview | Version history · All versions |
|---|---|
| Back · Dec 1, 4:04 PM · Restore this version | Today · Dec 20, 10:02 AM · Current · Editor A |
| 42 edits · Previous change · Next change | Last week · Dec 10, 6:51 AM · Editor B |
| 6 unchanged rows collapsed · Expand | This month · Dec 1, 4:04 PM · Editor B · Selected |
| Row 7 · AM In · ☐ → ☑ | Expand to see individual edits |

Group versions by date, show timestamps and editor names, mark the current version, and allow selection, expansion and navigation between changes. Preview the historical roster, event headings, checkboxes and fines as they were. Outline changed cells and collapse unchanged rows with an expand control. Offer full-sheet view. Cell history lists old and new values, author, time and source. Filter the audit log by user, event, student, date and action.

Proposed scope: each saved action creates a revision, with grouped display for consecutive edits. One import is one expandable revision. Admins can preview and restore attendance for the selected semester and group. Show affected cells, skipped records and fine differences first. Require a reason. Restore matching stable student and checkpoint IDs only. Flag changed membership, missing columns and changed rates for separate review. Recheck for concurrent changes before applying. A restore appends a new version. It never erases history, rolls back payments or changes permissions. Other editors can undo their own latest authorized edits if unchanged since. Log roster, settings, sharing, account, event and financial changes separately. Keep passwords and access secrets out of history.

## 4. Semesters and finances

Each academic year and semester owns its rosters, events, attendance, charges, payments, history, links and summary. Open the active semester by default. Admins can start empty or copy a roster, bulk-promote year levels, retain or reassign officers, choose carryover and set the active term. Preview every fourth year before promotion. Only explicitly selected graduates leave the roster. Continuing students remain in fourth year or Officers. Choose debts separately, including optional summary-only graduates. Do not copy checks, events, payments or links. Archive for read-only access. Lock to prevent changes including imports and restores. Admin unlocking or reopening requires a recorded reason.

Enter students individually or paste tab-separated ID, surname, given names, middle initial (optional) into a selected group. Preview duplicate IDs and missing required fields across all groups. Preserve IDs as text. Reassignment moves one membership without duplicating the student. Keep previous terms unchanged.

Summary shows each person, group subtotals and department totals for opening carryover, current fines, adjustments, paid and outstanding. Show total cash collected during the semester separately from charges assessed. Record partial payments with amount, collection time, collector, reference and allocation. Keep a student transaction history. Correct errors with a linked reversal and reason. Export authorized reports to Excel and PDF.

Proposed accounting rule: link carried debt to the original obligation once. Allocate payments to the oldest balance first. A ₱200 carryover plus ₱350 in new charges less ₱150 paid leaves ₱400. The original debt has ₱50 left. Count the ₱150 once in the receiving semester. Preserve prior closing reports. Proposed default: list graduates and uncopied students with unpaid balances for admin review. Include selected debts in Summary only, without creating attendance rows. Without carryover, exclude old debt from the new term. Prevent duplicate payments on retries and reject overpayments. For finalized events, require an admin to reopen with a reason, preview and post only the difference on refinalization. Keep the old posted amount until then. A reduction below payments creates a visible credit for review. Never silently alter cash receipts.

## 5. Accounts and sharing

Login uses ID number and password only. Admins set full name, ID, password, role, account status, group scope and permission overrides. Support multiple admins, password resets and disabling accounts while preserving authorship. Store password hashes, enforce permissions on every server request and terminate disabled sessions. Roster membership alone grants no editing privileges.

| Starting role | Default authority |
|---|---|
| Admin | All management, settings, accounts, reports, sharing, history and restoration |
| Attendance Officer | View, check and import attendance for assigned groups |
| Treasurer | View attendance and financial summaries, record payments |
| Viewer | Read authorized sheets and summaries |

Allow individual grants and restrictions, including names management. Restrict exports to authorized data. Keep full restoration admin-only.

Each semester starts unshared. Admins can enable a read-only sheet link, individual lookup by the semester’s student ID and surname, or both. No account login required. Default to individual lookup when sharing and keep payment details hidden unless enabled. Only finalized events appear. Public fields with payments hidden are display name, group, attendance and current fines only. Hide IDs, carryover, balances, receipts and payment totals. Show a preview of exactly what visitors can see. Public links cannot switch terms, expose internal history or edit data. Limit lookup attempts. Unshare immediately revokes future access. Regenerating a link invalidates the previous one. Changing the active semester never redirects an old link to new records. Exclude prior-term details from a shared sheet even when an opening balance is displayed.

## 6. Approaches and delivery sequence

**Selected technical direction.** A database-backed web app with one shared spreadsheet-style interface gives staff concurrent editing, permission checks and reliable financial history. A Google Sheets extension would retain familiar editing but require separate controls for public access, payment records and restoration. The department chose the spreadsheet interaction. Use GitHub, TypeScript, Cloudflare Workers and D1 Free.

### Platform and future QR scanning

Keep both delivery options open. Start with a responsive web app that works on phones and desktops. A dedicated mobile app can use the same attendance service later if needed. Keep camera capture separate from roster matching and saving. Both clients must share the same permissions, event rules, history and duplicate checks. Plan these boundaries now. Camera scanning is a later phase.

**QR contents:** the person’s name only. No year, student ID, officer designation or checkpoint is encoded. Keep a stable internal roster ID for saved records. Login and CSV identification are unchanged.

Proposed scanning workflow:

1. An authorized staff member opens the event day and selects one enabled checkpoint for the line, such as PM IN. Keep it visible and selected until changed. Never infer OUT from a second scan.
2. Treat the scanned text as a name. Trim whitespace, collapse repeated spaces and compare without regard to capitalization. Preserve accents and suffixes. Compare against approved roster name formats, including officers. Never automatically accept a partial or approximate match.
3. Check for duplicates across the semester before narrowing by staff permissions. For one unique, eligible match, display the name and roster group for staff confirmation. A name alone cannot prove identity. For multiple matches, leave attendance unchanged until staff verify the person using a separate detail such as a student ID. If restricted access prevents resolution, refer to an admin without disclosing restricted records. For no match, offer manual search.
4. Save the confirmed check under the internal ID. Record staff member, time, checkpoint and QR source in history. Repeated scans of the same person for the same checkpoint return “Already checked” without another edit. Never overwrite an excuse or edit a locked or finalized record. Keep manual checking available if camera access fails.

Future acceptance check: scan two students with identical names in different groups, an officer, an unknown name and a repeated scan during a PM-only event. Verify no ambiguous scan changes a record, no AM check exists and manual and QR edits appear in the same history.

### Initial delivery stages

| Stage | Deliverable and acceptance check |
|---|---|
| 1. Accounts and terms | A scoped editor cannot write outside their year. Creating a new term leaves the original roster intact. |
| 2. Rosters and grid | Paste detects duplicate IDs. An officer appears once. Fines starts at zero and follows the last enabled column. |
| 3. Events and attendance | Verify ₱250 per check totals ₱1,000 for four misses and a flat ₱250 totals ₱250 for the same misses. Verify AM-only, PM-only, full day, uniform, custom rates, excuses and simultaneous edits. An open event adds zero charges. |
| 4. Imports and history | Check exact cutoff boundaries and duplicate imports. Preview and restore an older revision without losing a later payment. |
| 5. Financial reporting | Verify default totals, corrections, partial payments, carryover, locks and exports against the examples above. |
| 6. Sharing and release review | Test both public modes, revoked links, hidden payments and attempts to access another term. Reconcile group and semester totals. |

Record revision data from the first editable feature. Before release, rehearse a full event and semester transition with sample records. This roadmap ends at design review. No application code, installation or deployment is included.





## Open-source and GitHub deployment plan

See [hosting options, setup and release checks](docs/Open-Source-Deployment.md). GitHub, Cloudflare Workers and D1 Free are selected. Selected license: [MIT](https://opensource.org/license/mit). No deployment has been performed.

Current hosting requirement: zero recurring cost, easy GitHub deployment and at least 24 months of records per closed semester. See route D in the linked proposal. Use Cloudflare Workers with static assets and D1 Free. Verify capacity and recovery before live use.
