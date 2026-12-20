# Running a partner programme

Start with the person authorising the work, the relevant programme, the source systems and their cutoffs. Use only access already granted. Check current company policy and Pause at execution. If an adapter is missing, use a permitted export or provider interface. Verify the saved result independently. Never route a prohibited promotion to another person.

## Agent calls

Use the installation’s signed MCP transport. Tools begin with `rattan.`. The company’s agent can call `rattan.workspace.revision` with an empty object to check freshness without reading business data. Read `rattan.workspace.read` after a reconnect. It returns the revision and the IDs used by other tools. The response to a successful tool call contains `revision` and `result`. Supply the operation fields as an object under `data`. For mutations include the latest `revision` and an `idempotency_key` at the same level as `data`. Company operations use the numeric workspace revision. A partner reads its own membership with `partner.read` and `data.partnerId`, then passes that opaque revision unchanged for a scoped submission or dispute. Offer reads carry a revision for the offer alone. A repeated key must identify the same call. A change to the authorized state can invalidate that revision. Read it again after a conflict.

Keep provider accounts and identity documents outside Rattan. Use IDs instead of names to match customers. Evidence references belong to the business and must remain retrievable. Never include API keys, sign-in links or payment credentials.

### Company delegation

The issuer binds the computer and the person it acts for. Keep that sponsor.
Owners and partners retain their existing rights with the primary scope.
For a delegated operation the sponsor must be an active Business admin on
this installation’s roster, with the same verified address and no partner
contact role. Ordinary membership, an invitation or a caller-supplied role cannot
establish company authority. Keep partner and company identities separate.

1. On the installation origin, GET `/.well-known/oauth-protected-resource/mcp`
   without credentials. An unsigned POST to `/mcp` also returns this URL in the
   401 bearer challenge. `/.well-known/oauth-protected-resource` has the same fields.
   Check that `resource` is the intended installation’s `/mcp`.
2. Look up the **full tool name** in `rattan_company_scopes`. For example,
   `rattan_company_scopes["rattan.claim.read_crm"]` is
   `["rattan:claim:read","rattan:company:claim.read_crm"]`. Both strings must be
   in `scopes_supported`. A missing entry means there is no advertised delegation.
   Never derive a grant from a name, parse prose or request the whole list.
3. With an existing signed token, check `server/discover` and `tools/list`.
   For delegated company access, use the published pair for the authorised operation.
   The first string must match
   the tool’s `_meta["com.runeditrun/scope"]`. Check its classes and input schema.
   Public metadata describes capabilities. The signed list can omit tools during
   Pause or before the company answers a class. Listing alone grants nothing.
4. Reuse existing authority. Ask once for the missing permission for this kind of
   work. The admin’s signed token needs **both** strings in its space-separated
   `scope`. An existing area grant alone gives no new access. A company grant
   for a different operation in the same area does not substitute.
5. Call `tools/call` with the full `name` and `arguments`. For a CRM read use
   `{"data":{"claimId":"CRM-672"}}`. Inspect `structuredContent.result` and
   `structuredContent.revision`. Check the fresh result after writes.
   An absent primary gives HTTP 403 `insufficient_scope`. A missing additional
   grant or ineligible sponsor can give a tool error `forbidden`. Its
   `_meta["com.runeditrun/error"].rattan_company_scopes` repeats the public
   mapping for a delegable operation. If the pair is present, check the role
   and membership separately. Never broaden access to resolve a role refusal.

For MCP 2026-07-28, POST JSON-RPC to `/mcp` with bearer authorization,
`Content-Type: application/json`, `MCP-Protocol-Version: 2026-07-28` and
`Mcp-Method` matching the method. For `tools/call`, set `Mcp-Name` to the full
tool name. A minimal read body follows. For `tools/list` or `server/discover`,
keep only `_meta` in `params` and omit `Mcp-Name`.

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28"},
    "name": "rattan.claim.read_crm",
    "arguments": {"data": {"claimId": "CRM-672"}}
  }
}
```

| Job | Area scope | Additional scope for the delegated admin |
| --- | --- | --- |
| Inspect CRM history without contact material | `rattan:claim:read` | `rattan:company:claim.read_crm` |
| Record or qualify a claim | `rattan:claim:manage` | `rattan:company:claim.record` |
| Prepare, link, withdraw or correct | `rattan:claim:manage` | `rattan:company:claim.link_crm` |
| Inspect disputes and competing evidence | `rattan:claim:read` | `rattan:company:claim.explain` |
| Explain a commission | `rattan:commission:read` | `rattan:company:commission.explain` |

A missing policy decision stops that kind of work. When the company elects
review, the call runs and returns a result and `_meta["com.runeditrun/review"].id`.
Only chosen reviewers can inspect and mark the review in `/agents`. Approval
holds the call (`input_required` on MCP 2026-07-28). Keep the arguments and key,
give the supplied URL to the designated person and resume with the returned
`requestState` after their decision. Never approve your own work. Respect Pause, Stop, revocation and every no-send choice.
Leave provider sign-ins and approvals, account creation, payments, paid plans and
legal commitments to the owner. A prepared packet grants no delivery authority.
Verify source identity and consent separately before acting.

The company’s policy classes still guard sensitive operations. In particular,
`commitment` covers importing prior membership and recording an evidenced claim.
`money` covers resolving credit, reconciling collections and commissions, staging
a batch and recording external receipts. Those gates protect changes to the books.
A recorded introduction preserves the original sales contact as `actor` and
the recording sponsor as `recordedBy`. It enters no new agreement. A receipt
changes the recorded balance and initiates no payment. Only an owner sponsor
can publish agreed terms. Only the recipient can assent in their session,
and only the partner’s own authorised contact can dispute its outcome.

### Synthetic integration handoff for SD and PR

The [computer journeys](../tests/computer.test.mjs) and [CRM journey](../tests/delegation.test.mjs)
exercise the built Worker with a disposable signer, local D1, no mail provider
and denied outbound traffic. After the pinned frozen install and `pnpm run build`,
run the following from the checkout.

```sh
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/computer.test.mjs tests/delegation.test.mjs
```

**SD** should preserve the single primary in `tools/list`. No tool requires a
pair unconditionally. For company delegation use the operation’s exact pair
from the public map. Check the signed catalogue under current policy too.
Class captions describe the policy category. The summary describes the effect.

| Signed sponsor and purpose | Required scopes | Native limit |
| --- | --- | --- |
| Installation owner | Primary | Existing company rights, including publication of agreed terms |
| Named recipient or partner | Primary | Own offer or membership only. Sales can submit its own claims. Finance can inspect its own statements and reports |
| Business admin acting for the company | Primary and exact additional scope | Active, matching, separate from partner contacts. No publication, assent or partner dispute |
| Ordinary member, pending invite or missing binding | No pair confers company access | Resolve eligibility with the company. Never select an admin |

**PR** should bind the approved computer in `act.sub` and `act.name`. The
issuer supplies the sponsoring Business person in `sub` and their verified
lowercase `email`. A caller cannot nominate an admin. In the [fixture](../tests/computer.mjs)
the same signed pair is refused for an ordinary member, succeeds after a
signed promotion and fails on replay after demotion. The computer ID, person
ID and native operator ID are distinct. Approval evidence identifies both the
computer and the native sponsor. The ledger records the sponsor’s address.

- The [test issuer](../tests/agent-signing.mjs) signs an ES256 `at+jwt` with a
  trusted `kid`, `iss`, resource URL `aud`, `business`, person and computer,
  `client_id`, `consent`, unique `jti`, `iat`, `exp` and space-separated `scope`.
  The usual lifetime here is 300 seconds, with a maximum of 900. Use
  `act.specialist` of `partnerships` for specialist policy.
- Settings and policy identify the same issuer, installation (`sub`) and
  Business. Base maps the bearer’s person through `owner_id` or a durable
  team ID and checks the active native operator and email. Both team roles
  project to native `member`. For delegation Rattan also checks the current
  Business admin mapping (`editor`), active roster row and address. After
  native confirmation, refresh the signed roster and check for `active`.
  A local role, an invitation or a computer ID alone is insufficient.
- For eligible ordinary work request only the explicit pair needed by the
  sponsor. Check [import scopes](#historical-inputs-and-shared-scopes) and any
  required `/2` receiver qualification for the exact combined grant before
  requesting management access. Keep the pair together on renewal. A new
  token with fewer scopes or expiry of the old bearer leaves held work
  outstanding. To withdraw authority, propagate the revoked consent or agent
  in signed policy and cease issuance. Verify the pending decision and read
  the records again. Removal, a tighter policy and Stop can prevent approval.
- This checks receiver behavior only. Confirm how the issuer binds the actual
  person, keeps roster IDs and activation current, qualifies a receiver and
  propagates revocation. If the person cannot be mapped, leave delegation
  unavailable. Live issuance and external CRM matching remain unverified.

## Draft the first terms

Start with an offering on the company’s own site, even before the first referral
or sale. Cite the page and separate what it says from your assumptions. Propose
who qualifies, which introduction gets credit, the referral window, commission
rate, hold period and refund treatment. Mark each proposed figure as subject
to the owner’s decision.

Use the [company delegation](#company-delegation) rules above. Request only the scopes needed for the next step.

1. Call `rattan.programme.preview` with the available [flat terms](../src/rattan/programme/index.ts)
   under `data` and `rattan:programme:read`. Even `{}` works. Preview saves nothing.
   For introduction-first terms use `track: "agency"` and `precedence: "introduction"`.
   Use days for `windowDays`, basis points for `rateBps`, zero bounty for a percentage
   and USD cents for amounts. Leave unknowns out instead of substituting zero.
2. Save with `rattan.draft.save` and `rattan:draft:manage`. Send the preview’s
   numeric `revision` and a unique `idempotency_key` alongside `data`. Include
   `id` (1–100 letters A–Z or a–z, digits, hyphens or underscores) and a
   nonblank `proposal` in `data`. Use a neutral ID distinct from a terms version.
   Optional `source` and `assumptions` are nonblank text. Optional `terms` holds
   only flat programme fields with string, number or null values. Keep the whole
   data object within 16,384 JSON characters. No referral or published version is
   required. A changed proposal needs a fresh ID. An identical submission at
   the current revision returns the existing ID.
3. Call `rattan.draft.read` with `rattan:draft:read` and only the saved `id` under
   `data`. Compare the returned proposal and assumptions. Give the owner the ID
   and the unresolved fields and reasons or calculation examples. The owner can
   open **Programme drafts** from Statements at `/app`. Validation reflects the
   save date. Preview again before any separately authorised publication.

Report the exact tool, scope and refusal if denied. Keep the draft in the reply
if unsaved. A draft or a ready preview grants no financial approval. Do not
publish terms, invite partners or initiate a settlement while drafting.

## Historical inputs and shared scopes

The top-level `importScopes` array in [seed.json](../seed.json) lists the grants
below. Check all the work a scope allows before requesting it. For example,
`migration.preview` saves a snapshot, while `programme.preview` only reads.

| Scope | Historical input | Other work using the same scope |
| --- | --- | --- |
| `rattan:claim:manage` | Shadow close and prior introductions with actor and date | Drafts of individual claims, CRM links, disputes and credit decisions |
| `rattan:migration:manage` | Incumbent files retained even at preview | Reconciliation, application, activation and rollback |
| `rattan:partner:manage` | Membership with prior acceptance and contacts | Invitations, applications and membership changes |
| `rattan:source:manage` | Dated collections, reversals and references | Source configuration |
| `rattan:tracking:manage` | Existing codes and dated checkout or click evidence | Destinations, link issuance, mapping and attribution |

An owner’s shared grant covers the whole scope. A delegated admin also needs the specific operation granted above. No read scope ingests history.
Drafting a programme uses neither these grants nor publication authority.
Action sync refreshes an existing subject from its bound company service.
Settlement receipts require a prepared batch. Neither is an archive restore.
Restoring an installation archive into empty resources and receiving signed
Stripe deliveries are outside MCP.

## Prepare the first invitation

Open **Agent tools** from the owner’s workspace. Use the installation's existing
Business pairing and company authority for `workspace.revision` and
`partner.invite`. These take `rattan:workspace:read` and `rattan:partner:manage`
plus the corresponding delegation scopes for an admin. The local owner link signs in to the browser. It
does not supply an MCP credential. For a fresh unpaired checkout you can run
`node --experimental-strip-types --test tests/recipient.test.mjs` to exercise
this sequence with disposable Business authority and synthetic identities.

1. Confirm the intended recipient is an active member of this installation
   under the same verified email in its Business roster. Use the existing
   company membership and sign-in process. A programme offer grants neither a
   Business seat nor a sign-in identity.
2. Read `rattan.workspace.revision` with `{}`. If the programme needs its first
   terms, the owner decides them. Publication of agreed terms through
   `rattan.programme.publish` requires an owner sponsor and `rattan:programme:manage`. The
   [field example](../src/rattan/programme/index.ts) shows an affiliate bounty.
   Keep the terms ID and the revision from the result. Use only agreed terms
   and existing authority.
3. Call `rattan.partner.invite`. Supply `data` with `id`, `partnerId`, `name`,
   `email`, `role` (`sales` or `finance`), `termsId` and a future UTC
   `expiresAt`. Set the top-level `revision` and a unique
   `idempotency_key`. Use your own stable offer and partner IDs.
4. The result's `delivery.url` opens the named offer. For a permitted delivery,
   use the authorised channel and record the observed result by calling
   `rattan.partner.invite` with the original `id`, `deliveryStatus` and
   `evidence`. In an isolated trial open the URL in the recipient's own session
   without delivering anything. Signed-out users sign in and return to the offer.
5. Only the contracting party named in the offer can accept that exact version.
   This is the reserved act, because the agent cannot provide another person's
   assent. The agent can read the offer with `rattan.partner.read` and
   `data.inviteId`. After assent, the recipient's agent can call
   `rattan.partner.record_acceptance` with `data.inviteId` and `data.termsId`
   under `rattan:partner:read`. This retrieves the native receipt. The company can
   read the offer with `rattan.partner.read` to see the accepted terms and receipt.
   Recheck the scoped portal before continuing.

## Terms, membership and referrals

1. Use `programme.preview` and `programme.publish` for dated terms. The two tracks can share a programme ID. Retain the exact accepted version for each partner. A fixed bounty with the full reversal rule reverses entirely on any reduction in eligible revenue. A prorated bounty follows the remaining share. Percentage fees round half up to USD cents on the remaining eligible basis. Distinguish a proposed change from an agreed amendment.
2. Use `partner.set_membership` for historical membership with acceptance evidence or to reconcile an authorised application with its verified identity evidence. A named applicant with an active installation session reads an approved application with `partner.read` and `data.applicationId`. The application URL uses `/partner/invitations?applicationId=…`. It follows the same native assent and receipt path as an invitation. Never infer contact permission from a registration.
3. Use `claim.draft` for preparation. Use `claim.record` for an evidenced introduction or registration. Include the source ID, customer, offering, partner ID, original actor, occurrence time and evidence. A named sales contact can submit through its own signed `rattan:claim:manage` grant. Use the recipient's own `partnerId` and `actor` email. Finance and competing contacts cannot submit those claims. A company agent can record prior evidence with the original submitter and add evidenced milestones. For an authorised introduction, the agent checks sharing permission, prepares the disclosure, sends through the permitted channel and checks its outcome.
4. After qualification, deliver to the authorised CRM. Use `claim.link_crm` with the matching external and read-back references and distinct delivery and read-back evidence. A win is a milestone. A collected payment is separate.
5. For attribution, use `tracking.observe` with kind `destination`, a permitted HTTPS product URL and evidence. Issue a link through `tracking.issue`. Register a provider-observed code with kind `code` before `tracking.map_code`. For a verified checkout record its kind, ID, sale ID, timestamp, evidence and code or first-party link reference. A click requires consent and an observed click time. Inspect the sale with `tracking.inspect`. The redirect sets no browser storage.

### Withdraw a wrong CRM link and record a verified replacement

Use [company authority](#company-delegation). The signed MCP tools below take the shown fields in
`data`. Read with `rattan:claim:read`. Each `rattan:claim:manage` call also
takes the latest numeric `revision` and a unique `idempotency_key` alongside
`data`. A partner cannot manage or inspect CRM evidence.

1. Call `rattan.claim.read_crm({claimId:"CRM-672"})`. Compare the current
   reference with the source account and offering. In the lab, a qualified
   introduction for account 841 has matching `externalRef` and `readBackRef`
   of `opp/999`. Matching strings alone cannot prove the right account.
2. Call `rattan.claim.link_crm({claimId:"CRM-672", action:"withdraw", expectedRef:"opp/999", reason:"Opportunity belongs to account 999, not account 841"})`.
   Repeat the read. Expect `withdrawn`, `current:null` and the original proof
   followed by the withdrawal in `history`. Leave it withdrawn while uncertain.
   The ordinary `link_crm({claimId})` now returns a withdrawal receipt. Only a
   never-linked qualified claim can produce a preparation packet.
3. Have the authorised host check the actual delivery and independently fetch
   the correct CRM record. Match the claim, account and offering. Keep external
   provenance there. Never redeliver on withdrawal. Use fresh opaque evidence
   references, no contact details or provider payloads. With `at` set to the
   actual UTC read time after withdrawal, call
   `rattan.claim.link_crm({claimId:"CRM-672", action:"correct", expectedRef:"opp/999", reason:"Host matched account 841 and studio-annual to opportunity 841", externalRef:"opp/841", readBackRef:"opp/841", deliveryEvidence:"delivery/2", readBackEvidence:"read/2", readBackAt:at})`.
   Rattan checks qualification, chronology, matching references and distinct
   evidence unused on this claim. It cannot authenticate the underlying CRM facts.
4. Read again. Expect `linked`, `current.externalRef` of `opp/841` and all three
   events with recorder and time. A lost write acknowledgement can be replayed
   with identical arguments and key. Treat it as a historical receipt. Always
   read current state afresh. On conflict inspect the winning revision before
   deciding whether a new action is necessary. To undo a mistaken correction,
   withdraw the current reference with a new reason and repeat verification.

**Rollback with the retained store.** Stop agent traffic and keep the latest
database, including the policy and replay records. To return to `8d257ac`,
confirm the roster and policy identify the same issuer and installation
before resuming. That build checks only the Business ID when comparing them.
Set `RATTAN_POLICY_INPUT` to its saved `dist/server` directory for the CRM
journey. It checks the journal, replay, dispute and settlement on the same
store in both directions.

Build `201f38e` understands delegated pairs but lacks the public mapping.
Preserve previously
authorised pairs and suspend new delegated discovery on that build. Check the
fresh CRM journal, original receipt and settlement as owner before resuming.
Recheck pending approvals because a changed summary requires a fresh decision.
To reproduce, save that build’s `dist/server` as a separate directory before
building this revision. Run the synthetic journey above with
`RATTAN_POLICY_CANDIDATE` set to the absolute saved directory. It reopens the
same D1 store with both builds, including a return to the current Worker.

**Rollback before delegation.** The released v0.1.10 Worker
understands the corrected link journal and settlement. It denies the new
delegated company calls. Verify the three events and original settlement with
an authorised owner on an isolated copy. Recheck authority before resuming.
Never restore a stale ledger to roll back code.

To reproduce this check after building, run
`RATTAN_BUILT_WORKER=1 RATTAN_POLICY_BASE=/absolute/path/to/saved-v0.1.10-server node --test tests/delegation.test.mjs`.
The test uses synthetic signed settings and MCP calls, the built Worker and
local D1 with outbound traffic denied.

**Older downgrade safety.** Keep v0.1.9 offline after a withdrawal. Its fresh
`link_crm({claimId})` lookup sees the withdrawal marker without an active
reference and rejects a replacement. Its timeline labels every CRM row as
linked and its replay cache can still return a prior link or contact packet. Use Business Stop
before any rollback and isolate old readers, including the UI. Preserve the
latest store and resume on a correction-aware build. Check status and history
before allowing work again. Restoring a pre-withdrawal snapshot would revive
the error and could lose later settlement evidence.

For the v0.1.9 lab, save that build's `dist/server` outside the
checkout, then build the change. Set `RATTAN_BASE_WORKER` to that absolute
saved directory and `RATTAN_BUILT_WORKER=1`. Run
`node --test --test-name-pattern='CRM withdrawal' tests/partner-outcome.test.mjs`.
The test switches builds on one local store with outbound requests blocked.

### Trace referrals through a refund

Use stable, opaque IDs and source references. Keep contact details, credentials and raw provider payloads out of evidence.

1. The redirect alone records no observation. With verified consent, the company’s agent can call `tracking.observe` before any sale with `{kind:"click", id, linkId, mode:"live", consent:true, occurredAt, evidence}`. Use the issued link ID and the UTC event time. Reuse the source event ID on redelivery. The result identifies the observation, partner and terms.
2. For an evidenced qualification use `claim.record` with `{id, claimId, status:"qualified", occurredAt, evidence}` on the recorded introduction or registration. The event has its own ID. Qualification alone earns nothing.
3. After reconciling the collection, submit the verified checkout via `tracking.observe` with `{kind:"checkout", id, saleId, linkId, linkSource:"click", consent:true, clickedAt, occurredAt, evidence}`. Use the original click time for `clickedAt`. Run `tracking.inspect` with `{saleId}`. An eligible click counts even if another introduction wins. Checkouts only identify a click by mode, link and instant, so matching checkouts add no second click. Separate site event IDs still count separately.
4. Resolve and reconcile as below, then reconcile the refund against the same sale and run commission reconciliation again. Call `report.run` or `report.export` with `{mode:"live", start, end}` for an inclusive UTC period. Partner finance includes its own `partnerId`. Check `clickCount`, `claimCount`, `qualifiedCount`, `saleCount`, `netBasisCents` and `netCommissionCents`. Qualifications count distinct claims with a qualified event in the period, even if recorded earlier or since won. Named claim milestones appear in live mode. Tracked milestones follow the sale mode. Claims themselves are shared across modes. Check coverage before treating counts as complete.
5. Follow `sales[].claimId` to the claim and `sales[].saleId` to `claim.explain`. The company can trace the credited introduction to the original actor, terms and evidence. Partner finance can identify its own claim and outcome. Source evidence and competing claims stay private.

## Close and corrections

Reconcile payments using the canonical collection reference. Inspect the underlying source before accepting a mapping. Review the account, offering, timing, evidence and applied precedence with `claim.explain` and `claim.resolve`. Run `commission.preview` before `commission.reconcile`. Inspect the basis and signed adjustments in the resulting statement. An unresolved claim belongs with the agent until evidence establishes credit.

A refused company call answers `invalid_arguments` with the command's own `reason`, such as `Payout cutoff is in the future`. Correct the call and send it again. A partner's refusal gives no reason, because the reason could name another partner's record.

### Settle an introduction against an affiliate code

[tests/partner-outcome.test.mjs](../tests/partner-outcome.test.mjs) runs this sequence through the signed door.

1. Publish both tracks for the same offering with `programme.publish`, both with `precedence: 'introduction'`. Record each membership with `partner.set_membership`. To give partners the sale reference, basis and reason on their statements, publish `portal.publish_material` with kind `settings` and `statementSharing: 'detail'`.
2. Record the agency's introduction with `claim.record` (kind `introduction`, original actor, time and evidence). The affiliate claim comes from checkout evidence. Issue the link and map the provider code before the sale. Record the collection with `source.reconcile`. Then call `tracking.observe` with kind `checkout` and the code, followed by `tracking.inspect`. The returned `claimId` is the affiliate's claim.
3. Call `claim.resolve`, then `claim.explain`. Each entry in `candidates` has the claim's time, `termsId`, evidence, `outcome` and `reason`. The losing claim's reason names the precedence rule and the claim that was credited. `history` records when the ruling was made and who made it.
4. `commission.reconcile` posts the earned entry. A refund recorded later through `source.reconcile` gets its own entry on the same `saleId` and `claimId` after the next `commission.reconcile`. Evidence that repeats or arrives out of order produces the same final entries.
5. `payout.prepare` opens one batch for the payable balance. A second ID for the same balance is refused with `already reserves this balance`. When nothing is payable, the batch carries no entries and offers zero, and `withheld` lists what is held back, such as a refund after settlement.
6. Use `portal.read_partner_view` with `{partnerId, role: 'finance'}` to see exactly what that partner sees. `finance.balance` gives commission, adjustments, settled and outstanding amounts. Each item's `adjusts` names the entry it reduces. `unstatedItemIds` lists entries that are not yet on a statement, such as a refund after settlement. A negative outstanding amount is carried forward under the terms' adjustment rule. Rattan never moves money.

Prepare a batch from eligible unpaid entries. The owner approves and initiates disbursement in the finance system. Deliver only within the current role; a call outside it is refused with `forbidden`. Read actual item outcomes from the provider and use `payout.record_receipts` to record them. Preserve the external ID on retries. A positive batch reserves the amount from preparation because it may already have been sent to finance. A late adjustment removes the amount available to submit while keeping the original reservation. Even after a refund, record the verified settlement against the original batch. Use the same evidence reference for updates to one unresolved attempt. Reconcile that attempt in finance before offering another batch. Record a verified failure with zero cents to close an unpaid remainder after finance establishes it will not settle. Partial receipts stay credited and the next batch applies the refund against what was actually settled. Never treat a file, draft or request as payment. When a provider requires someone else to act, give that person the exact permitted step and reason, then independently read back the result and resume.

### Dispute a lost referral after settlement

Use signed MCP `tools/call` with the `rattan.` prefix. The arguments below show
`data`. For each write add the caller's latest `revision` and a fresh
`idempotency_key` alongside `data`. Retry an uncertain call with the same
arguments and key. Respect Pause, approvals and the current contact role.

1. **Partner finance** calls `portal.read_partner_view({partnerId})`. With detail
   sharing, each own claim lists the live decisions' `saleIds`, including losses.
   Summary and sales views omit these references. If a reference is missing,
   ask the programme contact for the permitted reference. Never guess IDs.
2. Call `claim.explain({partnerId, saleId})` for the relevant sale. Check the
   outcome for your claim and use this read's opaque revision for
   `claim.record_dispute({partnerId, saleId, claimId, evidence})`. Supply a
   nonblank evidence reference. Read back your submission in `disputes`.
   These steps use `rattan:portal:read`, `rattan:claim:read` and
   `rattan:claim:manage`. The last scope is shared. A partner cannot adjudicate.
3. **Company agent** reads `claim.explain({saleId})` for both candidates, the dispute
   and history. Verify the evidence independently. To credit an eligible claim
   using its recorded evidence on the first collection, call
   `claim.resolve({saleId, claimId, evidenceId: claimId})` with the company’s
   numeric revision. A submission alone grants no credit. Check
   `commission.preview({saleId})`, then `commission.preview({})` before
   `commission.reconcile({})`, which posts all pending differences.
4. **Each finance contact** repeats the first two reads and calls
   `commission.explain({partnerId, lineId})` with `rattan:commission:read`
   for each own `finance.items[].id`. Check the rule, basis and signed cents.
   Subtract settled receipts from the sum of items. Include unstated entries
   once. Use `portal.read_partner_view({partnerId, statementId})` for an
   existing batch. The original receipt stays on that statement. A reversal
   links to the original item through `adjusts`.
5. **Company agent** checks `payout.prepare({id, partnerId, mode: "live", cutoff})`
   only when authorised to prepare a batch. A collection already settled to
   another partner is withheld as `collection-reserved`. In this case the new
   credit is outstanding and unstated. The partner can verify the amount in
   `finance.items` but cannot inspect the other settlement or release the hold.
   A matured commission alone does not authorise another payment.

## Move an existing programme

`/app/import` compares one historical sale. For an incumbent programme, use
`rattan.migration.preview` with an authorised USD export and stable source
references. Follow the [migration input examples](../src/rattan/migration/index.ts)
for the source profile and rows. Supply independent period totals, partner
balances and observed route evidence to `rattan.migration.reconcile`.
Apply only a matching reconciliation with `rattan.migration.apply`. The
result preserves historical facts as shadow and does not transfer funds.

Before any authorised cutover, verify each URL and the actual system responsible
for each payable balance. Pass that evidence to `rattan.migration.activate`.
If the company authorises a rollback, restore its former routing through the
permitted system, verify the served targets, and record the evidence with
`rattan.migration.rollback`. These tools record the verified state and do not
change hosted routing on their own.

## Restore

Retain the prior application revision and take a private backup before changing routing. Restore into an empty copy with matching schema and private settings. Compare partner IDs, entitlement, each adjustment and all open or settled references, then verify the current role and access restrictions. Reconcile any finance activity after the cutoff against its original references before resuming.

## Shadow comparison through MCP

Call `rattan.claim.reconcile_shadow` with the same evidence as the signed-in form. Supply strings for `programme`, `offering`, `terms`, `customer`, `agency`, `intro`, `affiliate`, `code`, `sale` and `refund`. Use YYYY-MM-DD for `accepted`, `introduced`, `sold` and `returned`. Use a percentage string for `rate`, the agreed positive whole number of days for `window`, and decimal USD strings for `amount` and `offset`. These form inputs are converted to integer cents at intake. Use the returned sale ID with `rattan.commission.explain`.

## Action evidence

For action cases, bind the company’s authorised case service as `RATTAN_ACTIONS`. The adapter reads only the service binding’s `/cases/{caseId}` endpoint. `handoff.sync` accepts a case ID and imports the scoped plan, materials and observed evidence [specified by the adapter](../src/rattan/actions/index.ts). Partner notes and provider text cannot change that authority. After `handoff.prepare`, persist the reservation with `handoff.assign`. Use the permitted external channel and reconcile the original attempt with `handoff.record_outcome`. An unknown result requires read-back before a repeat.

## Billing intake

For a historical comparison, use the shadow form or configure a mapped source. Direct Stripe intake is optional and disabled by default. For an already authorised endpoint use `source.configure` with its source ID, provider `stripe`, account, endpoint kind (`direct` or `connect`), mode (`test` or `live`) and price mappings. Add mappings in batches of up to 1,000. Existing mappings are immutable across batches. The private Worker binding `RATTAN_STRIPE_WEBHOOK` holds a JSON object containing `sourceId`, `account`, `mode` and the endpoint signing value in `secret`. Keep that value out of agent calls and source control. POST deliveries to `/api/rattan/stripe` must carry a valid timestamped signature for the raw body. Inspect outstanding discrepancies with `source.inspect` before closing the period. A billing delivery cannot initiate a payout.
