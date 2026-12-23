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
3. **Discovery grants no authority.** An unanswered class can hide a tool. A blocked class can still be listed. Every call depends on current policy, role, consent and the selected records. Honour Pause, Stop, revocation, erasure, no-send decisions and owner approval. For a hold, [bring the request to the owner](programme.md#bring-a-request-to-the-owner) when it carries `business_request`, retain the exact call and resume with its `requestState` after the designated person's decision. Never self-approve.

The alternatives in `visibleTo` refer to `discovery.roles`. The following additional routes require separate signed identities and a current roster. They are exercised locally with a synthetic issuer.

- Only `rosterAdmin` uses the ordered pair at `rattan_company_scopes[fullName]`. Both the primary and operation-specific extra must be on **one bearer**. Verify the same pair in the installation metadata. The sponsor must be an active, matching admin outside partner contacts. A missing pair rules out delegation. On a shared tool the extra selects the admin check for a non-owner and can hide the partner path. Never combine bearers, infer a grant from a name or add an extra to obtain a role.
- A named recipient can inspect their own invitation or application. The person assents in their native session. Despite its name, `partner.record_acceptance` only reads their prior receipt with active membership.
- Sales and finance contacts use their own `partnerId`. Sales intake permits drafting and recording one's own submission with the opaque membership revision from `partner.read`. A `claimId` milestone requires company authority. Finance can read scoped reports and explain an own `lineId`. Neither role gets the company dispute list. Only the partner can file an evidenced dispute about its own outcome.

## Follow your writes

Use the same signed agent, client and sponsor throughout. The built-in `rattan.events.list` needs `events:read`. To see a Rattan change, include the relevant native grant on that **same bearer**. A separately signed roster admin also needs the exact company scope for the operation in the right column. Use a separate cursor per grant set.

| Change type | Current access checked for the change |
| --- | --- |
| `rattan.draft.save` | `rattan.draft.read` |
| `rattan.partner.invite`, `rattan.partner.set_membership` | Company `rattan.partner.read` |
| `rattan.programme.publish` | `rattan.programme.read` |
| Company `rattan.claim.record`, `rattan.claim.link_crm` | Company `rattan.claim.read_crm` |
| Other company writes | The original write operation |
| Partner submissions and disputes | The original operation, active membership and original role |

Each signed write that appends a native revision emits one change with the tool name as its type. The URI identifies that change. Treat it as opaque. Base supplies a stable ID, timestamp and the agent acting for the sponsor. A hold can produce an approval event. The record change appears only on successful execution, including execution by approval before the agent resumes. Reads, statement inspections, refusals, unchanged saves and replays create no record changes.

### Reopen a draft in the local lab

Use the [signed wire format](programme.md#company-delegation) and the following `tools/call` parameters against a disposable store with the owner’s autonomous lab policy. The examples use the same manager throughout. With `events:read rattan:draft:read`, first save the current cursor.

```json
{"name":"rattan.events.list","arguments":{"limit":1}}
```

Read `events` and `cursor` directly from `structuredContent`. Pass each non-null cursor as `after` until an empty page leaves it unchanged. An empty page can advance past hidden changes. Keep that final cursor. With `rattan:workspace:read`, call `{"name":"rattan.workspace.revision","arguments":{}}`. On a fresh store the revision is zero. With `rattan:draft:manage`, save the proposal once.

```json
{"name":"rattan.draft.save","arguments":{"revision":0,"idempotency_key":"first-proposal","data":{"id":"studio-71","proposal":"Private trial rate","assumptions":"Check qualification"}}}
```

Return to `events:read rattan:draft:read`. Substitute the saved cursor, omitting `after` if it was null. Follow pages and match `type` equal to `rattan.draft.save`. Check `actor.agent.id` and `actor.for.id`. Pass the event’s entire `uri` as the sole selector.

```json
{"name":"rattan.events.list","arguments":{"limit":1,"after":"<saved cursor>"}}
```

```json
{"name":"rattan.draft.read","arguments":{"data":{"id":{"eventUri":"<save event uri>"}}}}
```

Confirm `structuredContent.result.id` is `studio-71`, compare the proposal and assumptions with the owner’s `/app/drafts` page and leave unresolved terms for the owner. Each fresh read costs one sensitive record. The ordinary ID lookup still works with just `rattan:draft:read`.

In the separate invitation lab, use `events:read rattan:partner:read` and the same paging calls. Use the `uri` of a `rattan.partner.invite` event.

```json
{"name":"rattan.partner.read","arguments":{"data":{"inviteId":{"eventUri":"<invitation event uri>"}}}}
```

Check `result.source.id`, `result.source.status` and `result.acceptance`. A prepared offer is open with no assent. Only the named recipient may accept in their native session. Read again after their decision. The URI alone grants no access. Neither read exposes an MCP resource template.

## Follow one introduction

The following JSON objects are `tools/call` parameters for the synthetic lab. Use the [wire headers and protocol metadata](programme.md#company-delegation) on each request. For a real read, use the authorised period and IDs from that installation. Check `structuredContent.result` on success. Stop on an error or missing evidence.

**Find the claim.** With `rattan:report:pipeline`, look up introductions by original submission date.

```json
{"name":"rattan.report.pipeline","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31"}}}
```

The lab returns `intro-7` in `introductions`. Keep the claim and partner IDs. For a next page use `nextOffset` as `data.offset` and pass `structuredContent.revision` beside `data`. Restart on revision change. IDs beginning with `~` are for comparison only. If separately allowed `rattan:claim:read`, check fresh CRM history with `rattan.claim.read_crm` and `{"data":{"claimId":"intro-7"}}`. A preparation, a CRM win and a replayed write cannot establish collected revenue.

### Page through cohort outcomes

With company `rattan:report:read`, follow the March cohort through April. For a busy day use the same day for both intake dates. Supply a fixed past UTC instant or a finished UTC day for `outcomesThrough`, at or after the intake end. If continuing from the pipeline, include its numeric `structuredContent.revision` beside `data` on the first call too. Otherwise start here.

```json
{"name":"rattan.report.run","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31","mode":"live","outcomesThrough":"2026-04-30","cohortPage":{"limit":50}}}}
```

Read `structuredContent.result`. The same whole-cohort `totals`, `basis`, `coverage` counts and cutoff appear on every page. Use totals once. One customer can count in multiple groups. The page omits the activity report. It follows named introductions **and registrations** by occurrence, so pipeline counts can differ.

When `nextOffset` is positive, copy it and the **same reply’s** `continuation` into the next request. Keep the original numeric revision beside `data`. For example, replace the illustrative reference below with the one just returned.

```json
{"name":"rattan.report.run","arguments":{"revision":42,"data":{"start":"2026-03-01","end":"2026-03-31","mode":"live","outcomesThrough":"2026-04-30","cohortPage":{"limit":50,"offset":37,"continuation":"0dbd734d-03df-489e-9c41-1a74d4e3446d"}}}}
```

Keep filters and revision fixed. Check that each returned offset equals the number of items already received and that the totals and cutoff still match the first page. `limit` defaults to 50 and ranges from 1 to 100. The 24 KiB result cap can shorten a page. Follow the returned offset until null and check the combined item count against `totalItems`.

The first call counts the full partner roster (minimum one), even with a partner filter. For three partners and three one-item pages, the sensitive measures are 3, 0 and 0. Each call still uses request capacity and goes through access, Stop, policy, approval if required, usage and audit. An exact retry can repeat a page. Count it once and follow only one sequence. Compare repeated items at the same offset and stop on disagreement.

For a pending approval, keep its `requestState`. After the decision, resume the same `tools/call` with that value beside `arguments` and the identical original arguments. The approved execution spends the allowance. Collecting it counts that execution once, so the seller can collect an approved opening page even when it used the last of the day’s allowance (3 of 3). Every other charge still counts, and a new opening is still blocked at the cap. Each poll reads the cohort again and checks the entire book, including later detail, before returning the unchanged page and its receipt.

Each page needs its own decision. After collecting a page, request the next one with its `nextOffset` and `continuation`, wait for that decision and collect it the same way until `nextOffset` is null. Do not infer approval from a hold or reuse it for another page. When the policy asks for review instead, a page that counts zero records can fall under another review rule with the same policy and reviewers. Each page opens its own review. An approval requires the same winning rule on every page. If the rules conflict, withhold the report.

A new report or a page without a continuation costs the full roster again. An offset and revision alone prove no prior charge. Keep the same sponsor, agent, client, consent, scopes, filters, cutoff and page size. References and approved pages can be used only on the original UTC day, under the same policy revision and while the original approval and its access remain valid. On a rate limit, wait as directed before retrying the same page while the reference remains valid. Discard the partial read and restart at the first page under current policy when UTC midnight passes, the report revision or policy changes, or approval evidence is refused. After upgrading from 0.1.24, discard its continuations and request states too. Late facts and credit corrections can restate past totals.

Match `items` of type `referral` by claim and partner ID. Read `outcome`, `firstSaleId`, `firstRefundStatus`, `milestoneCount` and `paymentCount`. A history can span pages. Join `milestone` and `payment` by claim ID, then `adjustment` by sale ID. Check `credit` for first and repeat collections. A partner filter restricts visibility, omits company firsts and can include posting references as `line` items. Review the trailing `group`, `interval`, `excludedReferral`, `excludedSale` and `exception` items.

Withhold figures until the entire read reconciles. If any single item cannot fit on a page, the read fails. Stop on a missing page, a refused call or an unexplained gap. Check exclusions and exceptions before drawing conclusions. Even after the final page, feed completeness is unknown. Label figures as observed through the cutoff, flag late evidence and gaps, and never infer zero from missing evidence. Test and shadow results are simulations. A CRM win cannot prove collection, and a recorded sale cannot prove settlement.

Omit `cohortPage` for the original full report with `cohort.referrals` and nested payments, or for CSV. Partner finance retains its own full report with `partnerId`. The page option is for signed company reads only. The lab shows `attributed`, sale `sale-7` and a partial refund. Only with `rattan:commission:read` can the company trace the calculation.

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
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/cohort-page.test.mjs tests/conversion.test.mjs
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/agent-events.test.mjs tests/change-access.test.mjs
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/agent-surface.test.mjs tests/agent-journey.test.mjs
node node_modules/@runeditrun/rer/edition-authoring/cli.mjs check
git diff --check
```

The lab creates disposable signed identities and local D1, disables mail, denies outbound requests and supplies a synthetic case service at the network boundary. The journey is test input only. The test resolves Base’s `$from` pointers against prior structured results, supplies a fresh key for each keyed call and uses the named recipient’s native form before reading the receipt. It compares the owner’s native CSV with the signed export. Never run these fixtures against an installation.

The installed verifier checks discovery separately from the roles used later in the journey. It uses distinct owner, recipient and sales identities. The owner makes policy decisions. The recipient posts their own assent before reading the receipt. The sales contact submits only for their own membership. No fixture grants a live role or enrolls a company.

For installed conformance in an isolated checkout with disposable data and mail disabled, run the following after the normal build. The verification build adds a test service to the Worker configuration. Discard that output. The last command rebuilds the ordinary unbound Worker and checks the deployment specification.

```sh
pnpm exec vite build --config tests/verify-vite.mjs
node node_modules/@runeditrun/rer/cli/agent-door.mjs .
pnpm run check:deployment-spec
```

After changing tool metadata or contract prose, run `node scripts/agent-surface.mjs write`, then `node node_modules/@runeditrun/rer/edition-authoring/cli.mjs lock`. For upgrades and an isolated return, follow the [retained store procedure](../OPERATIONS.md#agent-access-on-retained-stores). Never reset a retained programme or replay an uncertain outcome.
