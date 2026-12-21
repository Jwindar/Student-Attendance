# Rollbook · Student Attendance

Rollbook is an open-source attendance and fines tracker built for a single department. It handles event-day attendance checkboxes, semester rosters, missed-check charges, and payment records using a TypeScript Cloudflare Worker (`src/index.ts`), static frontend assets built into `dist/`, and one private Cloudflare D1 database.

GitHub stores source code only. Local databases (`.wrangler/`) and local secrets (`.dev.vars`) stay out of Git via `.gitignore`, and live department records live privately inside your own Cloudflare D1 database. You do not need a live Cloudflare deployment or a GitHub push to run or develop Rollbook locally.

## Run locally

Install Node.js 22.19 (or a newer compatible LTS) and npm, then run these commands from the project folder:

```bash
npm ci --legacy-peer-deps
npm run setup:local
npm run migrate
npm run dev
```

On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

1. `npm run setup:local` creates a private `.dev.vars` file in the project root without overwriting an existing one. Open `.dev.vars`, copy only the value after `BOOTSTRAP_SECRET=`, and keep the file out of Git.
2. `npm run migrate` creates the local SQLite database under `.wrangler/`.
3. `npm run dev` builds the frontend and starts the local Wrangler server. Open the local URL Wrangler prints, enter your setup secret once, and create the first administrator using an ID number and a password of at least 15 characters.
4. After setup, sign in with your ID number and password. Keep database backups outside this repository.

If you want to try the interface without touching real records, open `/demo` on the same local origin. It loads a fictional, in-memory sheet that resets on refresh. A new installation starts empty with public sharing disabled.

## Deploy to Cloudflare Workers and D1

GitHub Pages cannot host Rollbook because it serves static files only and cannot run the Cloudflare Worker (`src/index.ts`) or the D1 database. Deploy to Cloudflare Workers with D1 instead (the free tier works for a department).

Before entering real records, read the [operations guide](docs/operations.md) and review [Cloudflare's setup guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/).

### Option 1: Deploy button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Jwindar/Fines)

Click the button above to clone and deploy a separate copy. If you maintain a fork, update the `url` parameter to point to your own repository.

During setup, check that Cloudflare creates a **new** D1 database bound as `DB`, set `BOOTSTRAP_SECRET` to a unique random value of at least 16 characters, and verify the build and deploy commands before authorizing. `npm run deploy` applies remote D1 migrations before publishing the Worker.

### Option 2: Manual Git import in Cloudflare

If you connect your GitHub repository manually in the Cloudflare dashboard, configure the D1 database, build command, and runtime secret yourself:

1. **Create the D1 database.** In Cloudflare, create a D1 database named `attendance` and copy its database UUID. `wrangler.jsonc` keeps a placeholder `database_id` (`00000000-0000-0000-0000-000000000000`) so the public repository never exposes a real database ID.
2. **Add the database ID build variable.** In your Worker's Cloudflare settings, open **Settings → Builds** and add a build variable named `D1_DATABASE_ID` set to your D1 database UUID.
3. **Set the Build and Deploy commands.** Under **Settings → Builds**:
   - Build command:
     ```bash
     test -n "$D1_DATABASE_ID" && sed -i "s/00000000-0000-0000-0000-000000000000/$D1_DATABASE_ID/" wrangler.jsonc && npm run build
     ```
   - Deploy command:
     ```bash
     npm run deploy
     ```
4. **Add the runtime setup secret.** Open **Settings → Runtime variables and secrets (Production)** and add `BOOTSTRAP_SECRET` as a **Secret** (not a plain Variable) with at least 16 random characters and no surrounding quotes or extra spaces. Click **Deploy** after saving so the running Worker loads it.
5. **Create the first administrator and remove the secret.** Open your production URL, submit the setup form with your `BOOTSTRAP_SECRET`, and choose an administrator ID and a password of at least 15 characters. Once the account is created, delete `BOOTSTRAP_SECRET` from Cloudflare runtime secrets.

### Connect a custom domain (optional)

1. Add your root domain to Cloudflare and wait until its status becomes **Active**.
   - If your domain is registered on **Name.com**, open **Manage Nameservers** (not **Manage Nameserver Registration**, which is only for custom glue records that require an IP address). Delete Name.com's default nameservers and add the two `*.ns.cloudflare.com` nameservers Cloudflare assigns.
2. Open your Worker's top **Domains** tab and select **Add → Custom Domain**. Do not create a manual DNS record for the subdomain; Cloudflare adds it automatically.

## Start a semester

1. Open **Settings** and configure your department name, timezone, and CSV import time windows. Each window includes its start time and excludes its end time.
2. Create an academic year and semester. In **Roster**, select a group and add students one by one, or paste tab-separated rows (`ID`, `surname`, `given names`, and optional `middle initial`) with no header row. Preserve leading zeros in student IDs, and put officers in **Officers** only.
3. Create an event. Pick AM, PM, or both, turn on the uniform check if needed, and verify student and officer fine rates separately. Open attendance to lock in the eligible roster for that event.
4. Mark attendance manually or review a CSV import. Check missed checkpoints and calculated charges before finalizing. **Fines** shows charges posted in the current term, while **Summary** separates payments from carried-over balances.
5. Before locking a finished semester, go to **Semesters → New semester → Copy a previous semester**. For a new academic year, promote years 1–3 and mark only confirmed graduates; unchecked fourth-year students stay in Fourth Year or Officers. Carrying unpaid balances is a separate choice, and graduates can still appear in **Summary** without attendance rows.
6. Limit staff accounts to the roles and groups they need. Preview any shared link before turning it on, keep student lookup codes private, and use fictitious data when testing.

## Troubleshooting

### `Failed to fetch` on the local "Set up Rollbook" screen

`Rollbook.bat` is a start/stop toggle. Double-clicking it a second time stops the local server on `127.0.0.1:8787`, even if the setup page stays open in your browser. Submitting the form while the server is stopped produces `Failed to fetch`.

Start the server again by double-clicking `Rollbook.bat` once (or running `npm run dev`), wait for it to come up, and submit the form again. If the server is running and the secret is wrong, the page shows `Invalid setup secret` instead of `Failed to fetch`.

### GitHub Pages does not run the app or save data

GitHub Pages only hosts static files and cannot run `src/index.ts` or Cloudflare D1. Deploy Rollbook to Cloudflare Workers + D1 using the steps above. Keep GitHub for source code only (`.wrangler/` and `.dev.vars` are ignored by `.gitignore`).

### Cloudflare build error: `assets.directory (/opt/buildhome/repo/dist) does not exist`

When you import the repository manually in Cloudflare, the **Build command** starts blank and the **Deploy command** defaults to `npx wrangler deploy`. That skips both `vite build` (which creates `dist/`) and remote D1 migrations.

Set the **Build command** to `npm run build` (or the `D1_DATABASE_ID` replacement command in Option 2 above) and set the **Deploy command** to `npm run deploy`.

### Cloudflare deploy error: `The database 00000000-0000-0000-0000-000000000000 could not be found [code: 7404]`

`wrangler.jsonc` ships with a placeholder UUID so the open-source repo does not expose a live database ID.

Create a D1 database named `attendance` in Cloudflare, add its UUID as a build variable named `D1_DATABASE_ID` under **Settings → Builds**, and set the **Build command** to:

```bash
test -n "$D1_DATABASE_ID" && sed -i "s/00000000-0000-0000-0000-000000000000/$D1_DATABASE_ID/" wrangler.jsonc && npm run build
```

### `Invalid setup secret` on the live Cloudflare site

This error usually comes from one of four setup mistakes:

- Entering the local secret from `.dev.vars`, or editing `.dev.vars.example` on GitHub (`.dev.vars.example` must stay blank and Cloudflare never reads it).
- Adding `BOOTSTRAP_SECRET` under **Builds → Variables and secrets** instead of **Settings → Runtime variables and secrets (Production)**. Build variables are not available to the Worker at runtime.
- Saving `BOOTSTRAP_SECRET` as a plain **Variable** instead of a **Secret**. `wrangler deploy` clears plain variables that are not declared in `wrangler.jsonc`, while secrets are preserved.
- Using fewer than 16 characters, pasting extra quotes or spaces, or forgetting to click **Deploy** after saving the secret.

To fix it, open **Settings → Runtime variables and secrets (Production)**, add `BOOTSTRAP_SECRET` (16+ random characters) as a **Secret**, click **Deploy**, refresh your production URL, and submit the setup form. Delete `BOOTSTRAP_SECRET` once the first administrator account is created.

### Custom domain or Name.com nameserver setup fails

In Cloudflare, custom domains are configured under the Worker's top **Domains** tab (**Add → Custom Domain**) after your root domain is onboarded and **Active**. Do not create a manual DNS record for the subdomain; Cloudflare manages it automatically.

On Name.com, open **Manage Nameservers** instead of **Manage Nameserver Registration** (which is for custom glue records with an IP address), delete Name.com's default nameservers, and add the two `*.ns.cloudflare.com` nameservers shown in Cloudflare.

## Verification

- `npm run check` — server and browser type checks.
- `npm run test:browser` — isolated browser rehearsal using installed Chrome.
- `npm run build` — browser production bundle.
- `npm test` — Workers compatibility suite.
- `npx vitest run --config vitest.local.ts` — local SQLite regression suite.
- `node --experimental-strip-types --test scripts/recovery.test.mjs` — backup encryption round trip.

## Release status

Development build. Review the [release checklist](docs/acceptance.md) and [deployment and release requirements](docs/Open-Source-Deployment.md) before entering real records. Free-tier capacity and retention are design targets; confirm them for your workload and keep independent backups. QR scanning is deferred, and a QR name alone will never authorize a write.

[Design](Attendance-Planning.md) · [Implementation plan](docs/superpowers/plans/2026-12-20-attendance-web-app.md) · [MIT License](LICENSE) · Copyright (c) 2026 Jwindar
