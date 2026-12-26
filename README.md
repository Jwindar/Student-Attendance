# Rollbook · Student Attendance

Rollbook is an open-source attendance and fines tracker for a single department. It runs on a TypeScript Cloudflare Worker (`src/index.ts`), serves the built frontend from `dist/`, and stores records in one private Cloudflare D1 database.

GitHub holds source code only. `.gitignore` keeps local databases (`.wrangler/`) and local secrets (`.dev.vars`) out of Git, and live department records stay in your own Cloudflare D1 database. You can run and develop Rollbook locally without pushing to GitHub or deploying to Cloudflare.

## Run locally

Install Node.js 22.19 (or a newer compatible LTS) and npm, then run these commands from the project folder:

```bash
npm ci --legacy-peer-deps
npm run setup:local
npm run migrate
npm run dev
```

On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

1. `npm run setup:local` writes a private `.dev.vars` file in the project root without overwriting an existing one. Open `.dev.vars`, copy the value after `BOOTSTRAP_SECRET=`, and keep the file out of Git.
2. `npm run migrate` applies the SQL migrations and creates the local SQLite database under `.wrangler/`.
3. `npm run dev` builds the frontend and starts the local Wrangler server. Open the local URL Wrangler prints, enter your setup secret once, and create the first administrator with an ID number and a password of at least 15 characters.
4. Sign in with that ID number and password. Keep database backups outside this repository.

A new installation starts empty with public sharing disabled.

## Deploy to Cloudflare Workers and D1

GitHub Pages serves static files only and cannot run `src/index.ts` or Cloudflare D1. Deploy to Cloudflare Workers with D1 instead (the free tier fits a single department).

Before entering real records, read the [operations guide](docs/operations.md) and review [Cloudflare's setup guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/).

### Option 1: Deploy button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Jwindar/Student-Attendance)

Click the button to clone and deploy your own copy. If you maintain a fork, change the `url` parameter to point to your repository.

During setup, check that Cloudflare creates a **new** D1 database bound as `DB`, set `BOOTSTRAP_SECRET` to a unique random value of at least 16 characters, and verify the build and deploy commands before authorizing. `npm run deploy` runs remote D1 migrations before publishing the Worker.

### Option 2: Manual Git import in Cloudflare

If you connect your GitHub repository manually in the Cloudflare dashboard, configure the D1 database, build commands, and runtime secret yourself:

1. Create a D1 database named `attendance` in Cloudflare and copy its UUID. `wrangler.jsonc` keeps a placeholder `database_id` (`00000000-0000-0000-0000-000000000000`) so the public repository never exposes a live database ID.
2. In your Worker settings, open **Settings → Builds** and add a build variable named `D1_DATABASE_ID` set to your D1 database UUID.
3. Under **Settings → Builds**, set both commands:
   - Build command:
     ```bash
     test -n "$D1_DATABASE_ID" && sed -i "s/00000000-0000-0000-0000-000000000000/$D1_DATABASE_ID/" wrangler.jsonc && npm run build
     ```
   - Deploy command:
     ```bash
     npm run deploy
     ```
4. Open **Settings → Runtime variables and secrets (Production)** and add `BOOTSTRAP_SECRET` as a **Secret** (not a plain Variable) with at least 16 random characters and no extra quotes or spaces. Click **Deploy** after saving so the running Worker picks it up.
5. Open your production URL, submit the setup form with your `BOOTSTRAP_SECRET`, and create the first administrator using an ID number and a password of at least 15 characters. Delete `BOOTSTRAP_SECRET` from Cloudflare runtime secrets once that account exists.

### Connect a custom domain (optional)

1. Add your root domain to Cloudflare and wait until its status is **Active**.
   - On **Name.com**, open **Manage Nameservers** (not **Manage Nameserver Registration**, which is only for custom glue records with an IP address). Delete Name.com's default nameservers and add the two `*.ns.cloudflare.com` nameservers Cloudflare assigns.
2. Open your Worker's top **Domains** tab and select **Add → Custom Domain**. Do not create a manual DNS record for the subdomain; Cloudflare adds it automatically.

## Start a semester

1. Open **Settings** and set your department name, time zone, and CSV import windows. Each window includes its start time and excludes its end time.
2. Open **Semesters** and create an academic year and semester. Admins can activate, lock, unlock, archive, unarchive, or permanently **Delete** a semester when it has no carryover links to another semester. Deletion requires a reason and clears the roster, events, attendance, appeals, fines, receipts, and share links.
3. In **Roster**, pick a group and add students one by one, or paste tab-separated rows (`ID`, `surname`, `given names`, and optional `middle initial`) with no header row. Keep leading zeros in student IDs, and place officers in **Officers** only. During an open semester, admins can **Edit** student details for that semester or **Remove** students who have no posted fines or payment receipts; officers with roster permission can reassign students between groups.
4. In **Events**, create an event, choose AM, PM, or both, turn on the uniform check if needed, and check student and officer fine rates separately. Creation opens attendance immediately and fixes the date, groups, sessions, and uniform option. While the event is open, you can edit its name, fine mode, and prices. Admins can **Delete** an event on an open semester as long as it has no payment receipts or carried-over balances.
5. Mark attendance manually or import a CSV, then review missed checkpoints and calculated charges before finalizing. Only finalized events count toward **Fines**, **Summary**, exports, and public sharing. If you reopen an event, its fines stay hidden until you finalize it again. **Summary** separates current-term charges and payments from carried-over balances.
6. Before locking a finished semester, go to **Semesters → New semester → Copy a previous semester**. For a new academic year, promote years 1–3 and mark only confirmed graduates; unchecked fourth-year students stay in Fourth Year or Officers. If the source changes after preview, review it again before confirming. Carrying unpaid balances is optional, and graduates can still appear in **Summary** without attendance rows.
7. Under **Accounts**, limit staff accounts to the roles and groups they need. Selecting all five groups gives department-wide access, including the **Department** tab in **Summary**.

## Taking attendance, history, and sharing

### Attendance sheet

Click any cell to select it and highlight that student's row, press `Space` to check or uncheck, and move across cells with the arrow keys. You can keep marking rows and switch groups while edits save. If the connection drops, the app retries once and shows **Retry** if needed. Wait for pending edits to finish before leaving, since closing or reloading the page can discard unsaved checks. If a check conflicts with another edit, review the listed students and reload the sheet before correcting them.

Right-click a cell on an open or reopened event to excuse a student or remove an excuse with a reason. Use the toolbar to filter by **Event**, search by name or ID, show **Unchecked only**, or open **Edit range** to check a continuous range of students for a chosen checkpoint.

You can collapse the sidebar with the top-left toggle to free up horizontal space on wide sheets; the browser remembers your choice, and the toggle hides automatically on phones where the top navigation scrolls horizontally. Form and search inputs disable browser typed-history popups (`autocomplete="off"`) so previously entered IDs do not stay visible on shared machines, and inputs use `16px` text on phones and touch devices to avoid browser auto-zoom while typing.

### Version history

Consecutive saves from the same account appear together. Expand **Earlier saves** to inspect a specific version. Approved appeals are recorded alongside manual, import, undo, and restore edits, and the **Edits** table shows each checkpoint change (`checked`, `unchecked`, `excused`). Clicking any cell opens its full edit log, and admins can restore an earlier version on an open semester.

### Public sharing

Open **Sharing** to configure either read-only view and preview what visitors will see before turning it on. Only events whose fines have been reviewed and finalized (**Review fines** → **Finalize event**) appear on the shared portal:

- **Individual lookup:** Use **Activate** or **Deactivate** on the card (no long URL to share). When activated for the active semester, students open **Individual lookup** straight from the main sign-in page (`/lookup`), enter their **student ID number** and **surname** (case-insensitive), and view their attendance grid, **Absences**, **Appeals**, and a top **Total fines** card (plus **Paid** and **Balance** when payments are enabled). Lookups are rate-limited per IP and per student ID. Existing `/s/...` lookup links continue to work while active.
- **Whole sheet:** Exclusively shared with anyone who has its private link (`/s/...`), managed with **＋ Create link**, **Copy link**, **Replace link**, and **Unshare**. Displays group tabs (`First Year`, `Second Year`, `Third Year`, `Fourth Year`, `Officers`), grouped event headers, read-only checkboxes, and name search. Student IDs and group totals stay hidden.

When payments are visible, an older semester shows its original fines and the payments collected in that term, with transferred balances marked as no longer due. The receiving semester's public view excludes carried-over debts and payments against them.

### Proof of attendance and appeals

Students have 7 days after an event is finalized (while the semester is open) to submit proof of attendance from **Individual lookup**. Clicking an open event card under **Absences** reveals **Upload proof of attendance**, where students attach 1–2 images (resized and compressed in the browser to ≤ 200 KB) and an optional note.

Each student can submit **1 appeal per event**. Once submitted, the upload button and deadline disappear for that event, and the submission appears under **Appeals** with its status (**Not yet reviewed**, **Reviewed**, or **Rejected**), any checkpoints marked present, and officer remarks.

Staff accounts with check permission review group-scoped submissions under **Appeals**, split into **Pending** and **Approved / Disapproved** tabs (highlighted green and red). Approving selected missed checkpoints marks them present and adjusts fines atomically while preserving existing receipts (creating a credit if already paid) and blocking edits if a carried-over balance is in a closed semester. Disapproving saves optional feedback without changing attendance or fines. Proof photos (`appeal_images`) are excluded from `.rollbook` backups and are pruned 30 days after review (or immediately when the semester is archived), keeping decisions, remarks, attendance, and fine history intact.

## Troubleshooting

### `Failed to fetch` on the local "Set up Rollbook" screen

Run `npm run dev` from the project folder and open the local URL it prints. Keep the terminal running while using the app. Press `Ctrl+C` in that terminal to stop it.

An open browser tab can still show the form after the server stops. Restart the server before resubmitting. When the server is running and the secret does not match, the page shows `Invalid setup secret` instead of `Failed to fetch`.

### GitHub Pages does not run the app or save data

GitHub Pages serves static files only and cannot run `src/index.ts` or Cloudflare D1. Deploy Rollbook to Cloudflare Workers + D1 using the steps above, and keep GitHub for source code only (`.wrangler/` and `.dev.vars` stay ignored by `.gitignore`).

### Cloudflare build error: `assets.directory (/opt/buildhome/repo/dist) does not exist`

When you import the repository manually in Cloudflare, the **Build command** starts blank and the **Deploy command** defaults to `npx wrangler deploy`. That skips both `vite build` (which creates `dist/`) and remote D1 migrations.

Set the **Build command** to `npm run build` (or the `D1_DATABASE_ID` replacement command in Option 2 above) and set the **Deploy command** to `npm run deploy`.

### Cloudflare deploy error: `The database 00000000-0000-0000-0000-000000000000 could not be found [code: 7404]`

`wrangler.jsonc` ships with a placeholder UUID so the public repository never exposes a live database ID.

Create a D1 database named `attendance` in Cloudflare, add its UUID as a build variable named `D1_DATABASE_ID` under **Settings → Builds**, and set the **Build command** to:

```bash
test -n "$D1_DATABASE_ID" && sed -i "s/00000000-0000-0000-0000-000000000000/$D1_DATABASE_ID/" wrangler.jsonc && npm run build
```

### `Invalid setup secret` on the live Cloudflare site

This error usually comes from one of four setup mistakes:

- Entering the local secret from `.dev.vars`, or editing `.dev.vars.example` on GitHub (`.dev.vars.example` must stay blank and Cloudflare never reads it).
- Adding `BOOTSTRAP_SECRET` under **Builds → Variables and secrets** instead of **Settings → Runtime variables and secrets (Production)**. Build variables are not available to the Worker at runtime.
- Saving `BOOTSTRAP_SECRET` as a plain **Variable** instead of a **Secret**. `wrangler deploy` clears plain variables that are not declared in `wrangler.jsonc`, while secrets are kept.
- Using fewer than 16 characters, pasting extra quotes or spaces, or forgetting to click **Deploy** after saving the secret.

To fix it, open **Settings → Runtime variables and secrets (Production)**, add `BOOTSTRAP_SECRET` (16+ random characters) as a **Secret**, click **Deploy**, refresh your production URL, and submit the setup form. Delete `BOOTSTRAP_SECRET` once the first administrator account is created.

### Custom domain or Name.com nameserver setup fails

In Cloudflare, custom domains live under the Worker's top **Domains** tab (**Add → Custom Domain**) after your root domain is onboarded and **Active**. Do not create a manual DNS record for the subdomain; Cloudflare manages it automatically.

On Name.com, open **Manage Nameservers** instead of **Manage Nameserver Registration** (which is for custom glue records with an IP address), delete Name.com's default nameservers, and add the two `*.ns.cloudflare.com` nameservers shown in Cloudflare.

### `Copy link` asks you to replace an older share link

Share links created before migration `0014_share_urls.sql` did not store a copyable URL token. Apply the latest migrations (`npm run migrate` locally or `npm run deploy` on Cloudflare), then select **Replace link** once on the card to enable **Copy link**.

### Local sign-in fails on an older `.wrangler/` database

Sign-in supports both old and current PBKDF2 settings, so you do not need to wipe your local database. Check the staff ID (including leading zeros), password, and account status, or have an administrator reset the password.

## Updating an existing installation

Back up the database before applying migrations. Migration `0015_open_draft_events.sql` opens any older draft events, `0016_membership_identity.sql` preserves each roster's display names while copying available student details into each semester, and `0017_appeals.sql` adds `days.finalized_at`, `appeals`, and `appeal_images` (backfilling `finalized_at` for previously finalized events). Review older records if an ID or surname had already changed; earlier values and records deleted before history snapshots were added may be unavailable.

## Verification

- `npm run check`: server and browser type checks.
- `npm run test:browser`: isolated browser rehearsal using installed Chrome.
- `npm run build`: browser production bundle.
- `npm test`: Workers compatibility suite.
- `npx vitest run --config vitest.local.ts`: local SQLite regression suite.
- `node --experimental-strip-types --test scripts/recovery.test.mjs`: backup encryption round trip.

## Release status

Development build. Review the [release checklist](docs/acceptance.md) and [deployment and release requirements](docs/Open-Source-Deployment.md) before entering real records. Free-tier capacity and retention are design targets; confirm them for your workload and keep independent backups. QR scanning is deferred, and a QR name alone will never authorize a write.

[Design](Attendance-Planning.md) · [Implementation plan](docs/superpowers/plans/2026-12-20-attendance-web-app.md) · [MIT License](LICENSE) · Copyright (c) 2026 Jwindar
