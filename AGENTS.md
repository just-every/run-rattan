# Rattan: agent instructions

Rattan is a Run Edit Run seed at just-every/run-rattan with the run site run-rattan.com: a product its company runs or
changes to fit. Run `pnpm exec rer VERB` from the checkout after a frozen install.

## Launch for review

`rer dev` gives a local look and sets up a fresh checkout itself: allow ten minutes, rerun if it times out.
Give the owner `RER_READY`'s address; `RER_OPEN` is a credential for the owner alone. Stop it with
`rer dev --stop`.

## Set up for a company

Follow the [set-up guide](https://github.com/runeditrun/agent-harness/blob/main/skills/set-up/SKILL.md)
and [Rattan's operating guide](OPERATIONS.md). For an offline plan run
`MAIL_PROVIDER=none pnpm exec rer deploy --dry-run --json`. The plan lists local
deployment inputs and records that the provider was unchecked. Keep secrets in
a private mode-0600 file. Company authorization governs hosted access, delivery
and settlement. The named recipient provides fresh assent to programme terms.

## Change it

Read `CONTRACT.md`, then change anything to fit. Every private route and server function checks the session and role
itself. Applied migrations never change; schema changes go in new numbered files. CI runs `rer verify`. Keep the
[agent door](https://github.com/runeditrun/base/blob/main/modules/agent-door/ADOPTING.md) current.

## Update and data

[take-update](https://github.com/runeditrun/agent-harness/blob/main/skills/take-update/SKILL.md) merges a release;
regenerate the source lock after a rer pin move. Use `/app/import` for a shadow close
and the [migration tools](docs/programme.md#move-an-existing-programme) for an incumbent programme.
[backup-and-restore](https://github.com/runeditrun/agent-harness/blob/main/skills/backup-and-restore/SKILL.md).

<!-- The sections above are Base's, regenerated from Base's foundation/template/AGENTS.md. Everything below is this seed's own and is kept as it is. -->

## Work on Rattan

To update from any version or go back, follow [Update Rattan](docs/updating.md) from the newest release, also
when a skill linked above is missing. [Back up the deployed database](OPERATIONS.md#back-up-the-deployed-database) yourself first.

Check [company delegation](docs/programme.md#company-delegation) before using
the signed door. Business currently signs only for the owner. Use the primary
scope. Conditional admin pairs require separate signed roster support. Respect no-send decisions and keep
partner identities separate. Use `rattan.claim.read_crm` for fresh status.
Replayed writes are historical. The host independently verifies CRM identity.

For a new programme, [draft terms for the owner](docs/programme.md#draft-the-first-terms)
from the company’s own site. Save privately with `rattan.draft.save`, read back
with `rattan.draft.read` and leave missing terms open. Then follow
the [first referral](docs/programme.md#first-referral-on-a-new-installation).
See `README.md` for other work.

Pinned reference: https://github.com/runeditrun/base/blob/95ba3ad68ef2100d558c61c47c2bfdd699c00327/TANSTACK-START-MIGRATION.md
Native-session/runtime evidence: https://github.com/runeditrun/base/tree/95ba3ad68ef2100d558c61c47c2bfdd699c00327/default-seed
