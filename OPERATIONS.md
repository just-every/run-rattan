# Rattan operations

Use the signed-in [shadow close](/app/import) for a historical referral comparison. The [programme guide](docs/programme.md) covers staged evidence and source reconciliation. Keep company archives private.

Follow [Run it locally](RUN-LOCALLY.md) in the Rattan checkout. The repository
lockfile pins rer. Use `pnpm exec rer` for the commands in this guide.

```sh
pnpm install --frozen-lockfile
pnpm exec rer check --profile first-party
MAIL_PROVIDER=none pnpm exec rer deploy --dry-run --json
```

The plan builds the real Worker locally and lists the deployment resources and
migrations. Expect `providerChecked: false` and `deployed: false`. This step
requires no provider credentials. Hosting and remote sign-in require a separate
authorised deployment and verification.

Use the [first invitation steps](docs/programme.md#prepare-the-first-invitation)
with the signed owner connection and the recipient’s own active installation
account. Business currently supplies no team roster. Separate partner and
admin sponsorship in the isolated tests uses a synthetic issuer.

To back up and restore the copy on this computer, use:

```sh
rer export --output exports/installation.rer
rer import --input exports/installation.rer --yes
```

These commands save and restore a supported installation archive. Archive restore requires an empty destination. For a deployed copy see [Back up the deployed database](#back-up-the-deployed-database). For an incumbent programme,
use the [migration tools](docs/programme.md#move-an-existing-programme).
The signed-in shadow close compares one sale and refund.

Use `rer describe` to inspect the checkout's actual
capabilities. `rer check --profile first-party` validates the
declared command contract; it does not run application journeys or contact a
provider.

## Local data and recovery

Setup and development use explicit owner identity and real local migrations.
Dev and preview use the same owner and canonical `.wrangler/state`. Local dev
sign-in uses the checkout’s private key; keep `RER_OPEN` private. Private
settings are kept in `.dev.vars` with mode 0600 and are not copied into build output.

Local export creates a private archive with an integrity receipt and explicit
exclusions. Rattan archives its programme revision ledger, alongside the durable authority
records declared by its adapter. Local sessions, private settings and transient
runtime state stay out of the archive. Archive restore validates and restores atomically
into an empty destination; confirmed reset preserves export archives. Run setup
after restore to establish a fresh owner. Each first-party seed verifies local
export/import/export equivalence across its supported resources. Remote transfer
is available only when the adapter declares complete resource coverage.

Preserve ambiguous state and applied migration history. Never place a remote
credential, owner secret or local resource ID in source. A schema change needs
a forward migration and verified transition/recovery.

## Deployment

The application dry run produces the offline plan above. Real deployment requires privately supplied `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` and the declared owner/session/setup secrets.
Choose outbound mail explicitly in an owned mode-0600 `--env-file`:
`MAIL_PROVIDER=none` needs neither `MAIL_FROM` nor `MAIL_API_KEY`. The deploy
reports mail off and names `rer signin`, the existing owner sign-in command
which requires the deploying account's credentials and owned deployment record.
Email sign-in and invitations remain unavailable; nothing is sent. For enabled
mail, set `MAIL_PROVIDER=resend` (or `sendgrid` or `cloudflare`), a real verified
`MAIL_FROM`, and `MAIL_API_KEY`. Cloudflare additionally needs a declared
`MAIL_ACCOUNT_ID` binding. Missing enabled-provider inputs still refuse. Do not
combine `none` with sending credentials. A missing provider never means off.
See the [deploy kit reference for the pinned release](https://github.com/runeditrun/base/blob/rer-v0.2.278/modules/deploy-kit/README.md#rer-deploy-inputs-the-hosted-owner-secret-changes-and-removal)
for account scope, resource ownership, migration, receipt and health checks.
Local validation does not prove hosted acceptance, provider delivery or remote
health.

### Where mail settings go

Never edit `deploy.json` or Wrangler vars for mail. From a computer connected to
the Business, a plain `rer deploy` asks the Business for this tool's sender
itself. For managed setup, run
`rer business call mail.sender --tool NAME --address URL --env-file FILE`.
rer installs the settings and key in the private file (0600). Pass the same
file to `rer deploy --env-file FILE`. The company's own provider
settings go in the same file the same way. rer binds each of these names as
given, over the defaults the checkout ships, whether or not `deploy.json` lists
them. A Worker already deployed keeps the mail settings it holds: change them
with `rer deploy --env-file FILE --set-secret` and the names that change.

## Back up the deployed database

Do this before every update, then follow [Update Rattan](docs/updating.md). The company’s agent may do it itself, on the company’s own Cloudflare account and on managed hosting, with the credentials that deployed the tool. The deploy names the database `run-rattan-production-db`. Another environment has its own name in place of `production`, and `rer deploy --dry-run` prints it.

The quick way back comes first. Note the bookmark this prints:

```sh
npx wrangler d1 time-travel info run-rattan-production-db
```

It is a point Cloudflare can restore this database to for a limited time, not a copy to keep. An export refuses a database with a virtual table. Rattan has none, so this lists nothing:

```sh
npx wrangler d1 execute run-rattan-production-db --remote --command "SELECT name FROM sqlite_master WHERE sql LIKE 'CREATE VIRTUAL%'"
```

Then save a copy:

```sh
npx wrangler d1 export run-rattan-production-db --remote --output exports/DATE.sql
```

- Pick a quiet moment. The tool answers nothing while the export runs.
- Keep the file and the download link private. They hold partner names, addresses, sales and payouts.
- Rattan keeps no files in object storage, so the file holds every record. It holds no secrets. Keep `SESSION_SECRET` and `INSTALLATION_KEY` from `.rer/deploy/production.secrets.env`, and `OWNER_EMAIL`, `MAIL_API_KEY` and `RATTAN_STRIPE_WEBHOOK` where the company keeps them. Without the same `INSTALLATION_KEY`, sealed settings cannot be read again.

Put the file back into an **empty** database only, never over one in use:

```sh
npx wrangler d1 execute EMPTY_DATABASE --remote --file exports/DATE.sql
```

This works only while no line of the file is longer than 100,000 bytes. A long import or 200 payments recorded in one call make a longer one. Then the command stops with `statement too long` and restores nothing. Check the file when you save it. This prints how many lines are too long:

```sh
LC_ALL=C awk 'length($0) > 99999 { n++ } END { print n + 0 }' exports/DATE.sql
```

If it is not 0, the file is still a complete copy that SQLite can open, but the bookmark is the way back. Settle the update within the days that Cloudflare keeps it.

This was tried on a local database with 100 sales: the copy held the same records, the same Worker read them, and no migration was left to apply. Nobody has run the export on managed hosting yet. If it is refused there, keep the bookmark and ask the host for a copy before you update.

## Programme size

Each revision is a row that holds what that change added or altered, so a
programme can grow past the 2,000,000 bytes D1 allows in one row. An ordinary
payment adds rows of about 700 bytes. A change too large for one row takes
several, saved together or not at all. A programme saved whole by v0.1.28 or earlier needs no
migration: its last whole revision stays where it is and the next change is
added after it.

A synthetic programme of 60 partners and 7,722 payments and refunds over five
years held 20 MB. Ordinary calls on it took about one second and a report about
three on a local store. No deployed database was measured. The programme is still read into the Worker for each call. Nothing
larger has been measured, so time a report before going far past that. The
database limit is 10 GB on a paid account and 500 MB on a free one.
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

Restore every row of `rattan_revisions` or none, with writes closed. A revision
missing before the last one, or a large change missing its last row, stops every
call. A backup that ends at an earlier change reads as the programme was then. Rows that no longer add up to the programme they recorded stop
the next change instead of being saved over.

v0.1.28 and earlier cannot read a programme once this version has changed it.
They answer calls on its records with an error and save nothing. [Take a backup](#back-up-the-deployed-database) before
upgrading. To go back, close writes and run `scripts/whole-programme.mjs` before
installing the older version. Its first lines give the commands. It works while
the whole programme is under 2,000,000 bytes. Past that, stay on this version or
restore the backup from before the upgrade. The older version pays and records
batches prepared here, but cannot export their statements and reports one that
pays nothing as not reconciled. Export those statements before going back.

## Agent access on retained stores

Close writes. Drain old writers. Reconcile each native hold separately before revoking the agent. Check the retained schema and apply missing 0051_agent_review_version.sql, 0052_agent_saved_authority.sql and 0053_agent_standing_approvals.sql once, in this order and before the new Worker answers. `rer deploy` does this itself.

Answer the requests that wait on v0.1.32 or earlier before the update. They never reach the owner’s Today. On `/agents` a No still closes one. A yes to a change ends it as `approval_evidence_changed` and saves nothing, because the request now says more than the owner saw. The agent then asks again under a new `idempotency_key`. A request asked on v0.1.21 or earlier closes as refused by itself, without a yes or a No (`approval_unbound`). The agent repeats the same call. Reconcile uncertain work against native evidence without replay. Inspect the applied migration ledger and the review version column, saved authority triggers and Business Stop trigger before admitting traffic. Do not infer a migration from a package version. Preserve cumulative withdrawals across policy changes.

For an isolated return, keep writes closed and [save the programme whole](#programme-size) first. Restore the signed v0.1.21 Worker with its matching source and keys against the forward store. It refuses to renew the policy stored here (`policy_stale`) until the Business signs a newer one. [Go back](docs/updating.md#go-back) has the whole order. Keep migrations, revisions, reservations, audit, approvals, evidence, replay records and revocations. The older Worker cannot enforce the new authority checks. Verify Pause, Stop and withdrawn access on the upgraded Worker before reopening writes.

The normal build leaves `RATTAN_ACTIONS` unbound. Sync and assignment require a separately authorised service. The [disposable verifier](docs/agent-surface.md#reproduce-the-local-lab) supplies its own isolated service. Never deploy its output.
