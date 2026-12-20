# Find a referral and read its outcome

Start with [agent-surface.json](../agent-surface.json) at the root of the public source. This file describes the union of the tools Rattan can list. You can inspect it without installing the app, opening a company store or signing in. Run this in the source directory to plan the three reads below. Each line shows one possible sponsor role and all the grants it needs for that tool.

```sh
node --input-type=module <<'JS'
import surface from './agent-surface.json' with { type: 'json' }
for (const name of ['rattan.report.pipeline', 'rattan.report.run', 'rattan.commission.explain']) {
  const tool = surface.tools.find(t => t.name === name)
  if (!tool?.readOnly) throw Error(name)
  for (const role of tool.visibleTo) {
    const grants = role === 'rosterAdmin' ? surface.rattan_company_scopes[name] : [tool.scope]
    console.log(name, role, grants, tool.classes, tool.clauses)
  }
}
JS
```

## Check the caller first

1. GET `/.well-known/oauth-protected-resource/mcp` on the authorised installation. Verify the resource origin, issuer and supported scopes. The current Business issuer signs for the **owner only**. Use only the primary `scope` already authorised for the job. An agent ID, a role in a prompt or a scope cannot select a different sponsor.
2. On the signed [MCP transport](programme.md#company-delegation) call `server/discover`, then `tools/list` for that bearer. Match the exact `name`, `annotations.readOnlyHint` and the three `_meta` fields `com.runeditrun/scope`, `com.runeditrun/classes` and `com.runeditrun/clauses`. Use the returned input schema. Recheck after a change or a refusal. There are no resource templates.
3. **Discovery grants no authority.** An unanswered class can hide a tool. A blocked class can still be listed. Every call depends on current policy, role, consent and the selected records. Honour Pause, Stop, revocation, erasure, no-send decisions and owner approval. For a hold, retain the exact call and resume with its `requestState` after the designated person's decision. Never self-approve.

The alternatives in `visibleTo` refer to `discovery.roles`. The following additional routes require separate signed identities and a current roster. They are exercised locally with a synthetic issuer.

- Only `rosterAdmin` uses the ordered pair at `rattan_company_scopes[fullName]`. Both the primary and operation-specific extra must be on **one bearer**. Verify the same pair in the installation metadata. The sponsor must be an active, matching admin outside partner contacts. A missing pair rules out delegation. On a shared tool the extra selects the admin check for a non-owner and can hide the partner path. Never combine bearers, infer a grant from a name or add an extra to obtain a role.
- A named recipient can inspect their own invitation or application. The person assents in their native session. Despite its name, `partner.record_acceptance` only reads their prior receipt with active membership.
- Sales and finance contacts use their own `partnerId`. Sales intake permits drafting and recording one's own submission with the opaque membership revision from `partner.read`. A `claimId` milestone requires company authority. Finance can read scoped reports and explain an own `lineId`. Neither role gets the company dispute list. Only the partner can file an evidenced dispute about its own outcome.

**Check the record after a write.** The built-in `rattan.events.list` takes `events:read` and accepts `limit` and `after` directly in `arguments`. Read `events` and `cursor` directly from `structuredContent`. Continue with the cursor until an empty page leaves it unchanged. A successful draft save can leave no visible change event. Confirm it with an authorised `rattan.draft.read` before acting again.

## Follow one introduction

The following JSON objects are `tools/call` parameters for the synthetic lab. Use the [wire headers and protocol metadata](programme.md#company-delegation) on each request. For a real read, use the authorised period and IDs from that installation. Check `structuredContent.result` on success. Stop on an error or missing evidence.

**Find the claim.** With `rattan:report:pipeline`, look up introductions by original submission date.

```json
{"name":"rattan.report.pipeline","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31"}}}
```

The lab returns `intro-7` in `introductions`. Keep the claim and partner IDs. For a next page use `nextOffset` as `data.offset` and pass `structuredContent.revision` beside `data`. Restart on revision change. IDs beginning with `~` are for comparison only. If separately allowed `rattan:claim:read`, check fresh CRM history with `rattan.claim.read_crm` and `{"data":{"claimId":"intro-7"}}`. A preparation, a CRM win and a replayed write cannot establish collected revenue.

**Find the outcome.** With separate company `rattan:report:read`, follow the March cohort through April.

```json
{"name":"rattan.report.run","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31","mode":"live","outcomesThrough":"2026-04-30"}}}
```

Match `cohort.referrals` by the returned claim and partner. Check `outcome`, `payments`, `firstSaleId`, `firstRefundStatus` and the report’s coverage. Without attributed payment evidence leave the outcome open. The lab shows `attributed`, sale `sale-7` and a partial refund. Only with `rattan:commission:read` can the company trace the calculation.

```json
{"name":"rattan.commission.explain","arguments":{"data":{"saleId":"sale-7"}}}
```

The lab’s $100 collection earned $20. The $25 refund reduced it by $5. Check the signed entries, pending changes and issues before reporting $15 outstanding. The recorded payout outcome is unknown. No payment is evidenced.

## Where to stop

| Need | Discovery or read | Separate authority |
| --- | --- | --- |
| Live challenge | With `rattan:claim:disputes`, call `rattan.claim.disputes` with `{"data":{}}`. This finds partner challenges on live sales. Billing reversals are excluded. | With company `rattan:claim:read`, copy `disputes[i].disputeRef` into `data.disputeRef` as the sole selector for `rattan.claim.explain`. Check history. A later decision alone proves neither resolution nor payment. Resolving credit and linking CRM evidence require `rattan:claim:manage` and independent source checks. |
| Handoff | With `rattan:handoff:cases`, call `rattan.handoff.cases` with empty data for this sponsor's prepared cases. | Management requires `rattan:handoff:manage`. Sync and assignment require the authorised `RATTAN_ACTIONS` service. For `verify_original`, reconcile the original attempt. A packet grants no dispatch or retry. Preserve reserved contributions for the actual speaker. |
| Earnings | The company can preview and explain with `rattan:commission:read`. | Posting entries requires `rattan:commission:manage`. Billing evidence needs its own source authority. |
| Payout | `rattan.payout.export` privately inspects one statement with `rattan:payout:inspect`. It is keyed and `readOnly: false` even though payment status stays unchanged. | Preparation and recording verified external receipts use `rattan:payout:manage`. The owner retains payment approval and initiation, programme publication decisions and legal commitments. Never retry an unknown payment. |

For a company write, use the latest numeric revision and a fresh `idempotency_key` beside `data`. Reuse the key only for the same operation. Replay returns historical evidence. Read current state separately. The [programme guide](programme.md) covers evidence formats, shared grants and recovery.

## Reproduce the local lab

Use the pinned Node and pnpm from the checkout. Run these commands from the root.

```sh
npm_config_ignore_scripts=false corepack pnpm@10.12.4 install --frozen-lockfile
node scripts/agent-surface.mjs check
corepack pnpm@10.12.4 run build:app
corepack pnpm@10.12.4 run typecheck
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/agent-surface.test.mjs tests/agent-journey.test.mjs
node node_modules/@runeditrun/rer/edition-authoring/cli.mjs check
git diff --check
```

The lab creates disposable signed identities and local D1, disables mail, denies outbound requests and supplies a synthetic case service at the network boundary. The journey is test input only. The test resolves Base’s `$from` pointers against prior structured results, supplies a fresh key for each keyed call and uses the named recipient’s native form before reading the receipt. It compares the owner’s native CSV with the signed export. Never run these fixtures against an installation.

For a retained-store comparison, set `RATTAN_BASE_WORKER` to the absolute path of the saved pre-change `dist/server` directory for the journey test. It reopens the same synthetic store with that Worker and then the new Worker. Both must preserve the revision, role filters, historical replay and fresh unknown payout. Undo a catalogue update by reverting the source change and its lock together. Keep the current store, configuration, audit, approvals, replay records and revocations. No migration, rewind or resubmission is needed.

After changing tool metadata or contract prose, run `node scripts/agent-surface.mjs write`, then `node node_modules/@runeditrun/rer/edition-authoring/cli.mjs lock`. The writer runs contract-docs, reads product and Base tool definitions and validates the declaration against the contract. The source tests check byte-for-byte regeneration. The pinned Base runtime conformance runner assumes one sponsor can list the entire declaration. That assumption cannot hold for owner and partner-only tools together. It also runs the journey as a single caller and checks for record-change events. The role-specific tests above verify the union and the saved outcomes. Keep the official checks enabled. These checks do not establish live issuance, delivery, external settlement or full Base runtime conformance.
