# Running a partner programme

Start with the person authorising the work, the relevant programme, the source systems and their cutoffs. Use only access already granted. Check current company policy and Pause at execution. If an adapter is missing, use a permitted export or provider interface. Verify the saved result independently. Never route a prohibited promotion to another person.

## Agent calls

Use the installation’s signed MCP transport. Tools begin with `rattan.`. The company’s agent can call `rattan.workspace.revision` with an empty object to check freshness without reading business data. For [partner disputes](#find-partner-disputes-after-a-restart), reconnect directly with `rattan.claim.disputes`. Use `rattan.workspace.read` only when authorised to inspect the wider workspace. It returns the revision and the IDs used by other tools. The response to a successful tool call contains `revision` and `result`. Supply the operation fields as an object under `data`. For mutations include the latest `revision` and an `idempotency_key` at the same level as `data`. Company operations use the numeric workspace revision. With separate signed sponsorship a partner reads its own membership with `partner.read` and `data.partnerId`, then passes that opaque revision unchanged for a scoped submission or dispute. Offer reads carry a revision for the offer alone. A repeated key must identify the same call. A change to the authorized state can invalidate that revision. Read it again after a conflict.

Keep provider accounts and identity documents outside Rattan. Use IDs instead of names to match customers. Evidence references belong to the business and must remain retrievable. Never include API keys, sign-in links or payment credentials.

### Company delegation

**Business today.** Business signs only for the owner. Use the primary scope
for permitted work. The computer executes for that owner. An email, actor ID,
display name or extra scope cannot establish staff access. Never choose a
sponsor or request a pair to turn the computer into an admin. Partner actions
require the partner’s own identity. Use their native session where supported.

**Conditional receiver support.** Separate partner or admin sponsorship would
require an issuer that signs the sponsoring person and a current team roster.
Business supplies neither for staff or partners. In the synthetic journeys,
a partner keeps existing rights with the primary. An admin needs an active
roster entry with an explicit matching ID, role and verified address, no partner
contact role and the exact pair below. An invitation or native membership
alone cannot establish company authority.

1. On the installation origin, GET `/.well-known/oauth-protected-resource/mcp`
   without credentials. An unsigned POST to `/mcp` also returns this URL in the
   401 bearer challenge. `/.well-known/oauth-protected-resource` has the same fields.
   Check that `resource` is the intended installation’s `/mcp`.
2. Look up the **full tool name** in `rattan_company_scopes`. For example,
   `rattan_company_scopes["rattan.claim.read_crm"]` is
   `["rattan:claim:read","rattan:company:claim.read_crm"]`. Both strings must be
   in `scopes_supported`. A missing entry means there is no advertised delegation.
   Never derive a grant from a name, parse prose or request the whole list.
3. Use the owner’s existing primary for owner work. Only for a separately
   signed, eligible roster admin, request **one fresh bearer containing both
   authorised scopes** for this operation in its space-separated `scope`.
   The extra alone fails. Separate tokens cannot be combined. A sibling
   operation’s grant cannot substitute. Never ask for scopes to change a role.
4. Check `server/discover` and `tools/list` on that bearer. Match the full
   name and primary against `_meta["com.runeditrun/scope"]`. Inspect the classes
   and input schema. The list reflects current grants, native eligibility,
   Pause and answered classes. A listed operation still checks the record
   and current authority on each call. Use `subscriptions/listen` with
   `notifications.toolsListChanged=true` and refresh the list on change.
   The separate Base tool `rattan.events.list` requires `events:read` and
   returns only events visible to the sponsor. For a Rattan change, include the
   [native grants for that record](../docs/agent-surface.md#follow-your-writes) on the same bearer.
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

| Job | Area scope | Conditional extra scope for a signed roster admin |
| --- | --- | --- |
| Inspect CRM history without contact material | `rattan:claim:read` | `rattan:company:claim.read_crm` |
| Record or qualify a claim | `rattan:claim:manage` | `rattan:company:claim.record` |
| Prepare, link, withdraw or correct | `rattan:claim:manage` | `rattan:company:claim.link_crm` |
| Find recorded partner disputes on live sales | `rattan:claim:disputes` | `rattan:company:claim.disputes` |
| Inspect disputes and competing evidence | `rattan:claim:read` | `rattan:company:claim.explain` |
| Read invitations and first introductions | `rattan:report:recruitment` | `rattan:company:report.recruitment` |
| Find introductions and their current progress | `rattan:report:pipeline` | `rattan:company:report.pipeline` |
| Find my retained handoffs | `rattan:handoff:cases` | `rattan:company:handoff.cases` |
| Read cohort outcomes | `rattan:report:read` | `rattan:company:report.run` |
| Export report rows | `rattan:report:read` | `rattan:company:report.export` |
| Explain a commission | `rattan:commission:read` | `rattan:company:commission.explain` |
| Privately inspect a prepared payout statement | `rattan:payout:inspect` | `rattan:company:payout.export` |

A missing policy decision stops that kind of work. When the company elects
review, the call runs and returns a result and `_meta["com.runeditrun/review"].id`.
Only chosen reviewers can inspect and mark the review in `/agents`. Approval
holds the call (`input_required` on MCP 2026-07-28). Keep the arguments and key,
give the supplied URL to the designated person and resume with the returned
`requestState` after their decision. When the answer carries `business_request`, [tell the owner’s Business](#bring-a-request-to-the-owner) first. Never approve your own work. Respect Pause, Stop, revocation and every no-send choice.
Leave provider sign-ins and approvals, account creation, payments, paid plans and
legal commitments to the owner. A prepared packet grants no delivery authority.
Verify source identity and consent separately before acting.

The company’s policy classes still guard sensitive operations. In particular,
`commitment` covers importing prior membership and recording an evidenced claim.
`money` covers resolving credit, reconciling collections and commissions, staging
a batch and recording external receipts. Private inspection of one prepared
statement uses only `sensitive` and a separate company grant.
A recorded introduction preserves the original sales contact as `actor` and
the recording sponsor as `recordedBy`. It enters no new agreement. A receipt
changes the recorded balance and initiates no payment. Only an owner sponsor
can publish agreed terms. Only the recipient can assent in their session,
and only the partner’s own authorised contact can dispute its outcome.

### Bring a request to the owner

A held call that only the owner can answer carries `business_request` under
`_meta["com.runeditrun/business-request"]`, with `tool` and `arguments`. Pass the
arguments once, unchanged, to that tool at the company’s Business. The request
then stands on the owner’s Today with its title, the partners, the sums in USD, the
sales behind them and the day. A credit decision, a posting or a payout lists each
sale. The field is missing when somebody else may have to answer: the policy names a
second approver, or `sponsor` in one rule and `role:owner` in another for the
same call. Then give the owner the approval address.

Collect the answer by repeating the same call. A No comes back as
`approval_rejected` with the owner’s `reason`. A yes runs the call once, however
often it is pressed or collected.

Keep recording while a request waits. A sale, an introduction or another posting
leaves it alone as long as a yes would still save exactly the same and the sums,
partners and other claims it names are the same. What the call leaves out can
grow in the meantime, such as commission after the last day of a payout. A
request ends when one of these changed, when the call would now be refused, or
when today’s totals pass a limit in company policy. The owner never says yes to
another sum than the one they saw. Repeating the call then answers
`approval_evidence_changed`, with what it was when you asked and what it is now.
Tell the owner, and ask again with the current `revision` and a new
`idempotency_key` if it is still right.

A request to post commissions stays pending if a decision on a renewal confirms
the same claim, partner and amount already in the request. A posting covers
every open sale, so a newly credited sale changes it, and so does a newly
recorded payment of a customer who is credited already. Do not let such a
record and a posting wait for the same evening. `rattan.handoff.sync` ends with any other entry of the company. What a partner enters leaves it alone.

A new call with an old `revision` is refused at once and reaches nobody.

A company whose only rule is the open `*` can be asked before the first
message of a kind to a customer. Rattan declares no such kind, because no tool of
Rattan sends a message:

| What reaches a partner or customer | Who sends it | Asked first |
| --- | --- | --- |
| Invitation mail | The owner, from `/app/partners/access` in their own session | Nothing new. The owner sends it |
| Sign-in mail | Follows when that person asks to sign in | Nothing new |
| `rattan.partner.invite` | Nobody. It prepares the invitation or records its delivery | The call itself, as policy says |
| `rattan.handoff.assign` | Nobody. It reserves one step the agent then carries out in another tool | The call itself, as policy says. The other tool has its own rules |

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
| Separate signed recipient or partner (synthetic) | Primary | Own offer or membership only. Sales can submit its own claims. Finance can inspect its own statements and reports |
| Signed roster admin (synthetic) | Primary and exact additional scope | Active, matching, separate from partner contacts. No publication, assent or partner dispute |
| Ordinary member, pending invite or missing binding | No pair confers company access | Resolve eligibility with the company. Never select an admin |

**Business issuer contract.** At `c8d60eeb` the access token has
`sub=business.owner_id` and `act.sub=executorId`. Settings have
`sub=installation`, `owner_id=owner` and `team=null`. The signed owner remains
the sponsor even if the grant includes both scopes. The executor is recorded
separately. The [roster fixture](../tests/computer.mjs) simulates a different
contract to check the receiver. The same pair fails for an ordinary member,
succeeds after signed promotion and fails again after demotion. The computer,
Business person and native operator have distinct IDs.

- The [test issuer](../tests/agent-signing.mjs) signs an ES256 `at+jwt` with a
  trusted `kid`, `iss`, resource URL `aud`, `business`, person and computer,
  `client_id`, `consent`, unique `jti`, `iat`, `exp` and space-separated `scope`.
  The usual lifetime here is 300 seconds. The resource metadata advertises a
  `bearer_max_lifetime_seconds` of 86400, and a key that lasts more than 900
  seconds ends when a newer policy is adopted. Use `act.specialist` of
  `partnerships` for specialist policy.
- Settings and policy identify the same issuer, installation (`sub`) and
  Business. Base maps the bearer’s person through `owner_id` or a durable
  team ID and checks the active native operator and email. Both team roles
  project to native `member`. For delegation Rattan also checks the current
  Business admin mapping (`editor`), active roster row and address. After
  native confirmation, refresh the signed roster and check for `active`.
  A local role, an invitation or a computer ID alone is insufficient.
- Only for a separately signed admin request the explicit pair for the operation. Check [import scopes](#historical-inputs-and-shared-scopes) and any
  required `/2` receiver qualification for the exact combined grant before
  requesting management access. Keep the pair together on renewal. A held
  request waits for its person for 30 days, or the wait company policy sets,
  and does not end with the key that asked. The yes is decided again under the
  policy then in force and acts once. Newer records, of the company or of a
  partner, end a held write only [when a yes would do something
  else](#bring-a-request-to-the-owner) than the person read. A held page of the cohort report is the
  exception: any newer company policy before the yes refuses it, and a further
  page of an opened report also needs its yes before UTC midnight of the day it
  was opened. The agent then asks again. Call the same tool with the same
  arguments and `idempotency_key` under a later key for the same request, then
  its receipt. To end a request, say No, revoke the original token (accepted
  for 31 days after it ended) or propagate a revoked consent or agent in signed
  policy and cease issuance. Pause and Stop withdraw outstanding Business
  holds even across Resume. Reconcile native work separately before revoking.
  Check the original record and decision before considering new work.
- These tests cover the receiver. Live issuance, qualification, renewal and
  independent CRM matching are outside the synthetic check.

## Draft the first terms

Start with an offering on the company’s own site, even before the first referral
or sale. Cite the page and separate what it says from your assumptions. Propose
who qualifies, which introduction gets credit, the referral window, commission
rate, hold period and refund treatment. Mark each proposed figure as subject
to the owner’s decision.

Use the [company delegation](#company-delegation) rules above. Request only the scopes needed for the next step.

1. Call `rattan.programme.preview` with the available [flat terms](../src/rattan/programme/index.ts)
   under `data` and `rattan:programme:read`. Even `{}` works. Preview saves nothing.
   `track: "agency"` pays for introductions and `track: "affiliate"` for links and codes.
   `precedence` says who earns when two partners claim one customer. `introduction-code-link`
   means an introduction, then a code used at checkout, then a link. `code` puts codes first and
   `first` takes the earliest claim. `introduction` leaves a checkout with one partner’s code and
   another’s link unresolved. Give every track for one offering the same value.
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
   `data`. With `events:read` as well, you can instead set `data.id` to `{"eventUri":"<uri>"}`
   from your [visible save event](../docs/agent-surface.md#follow-your-writes).
   Extra fields such as `partnerId` or `measure` return `invalid_arguments`
   before a policy decision. Each fresh read of one proposal counts as one sensitive record, even
   with many partners. The per-call and daily limits both apply. Resuming an
   approved read checks current access and policy again without adding another
   charge. Compare the returned proposal and assumptions. Give the owner the ID
   and the unresolved fields and reasons or calculation examples. The owner can
   open **Programme drafts** from Statements at `/app`. Validation reflects the
   save date. Preview again before any separately authorised publication.

Report the exact tool, scope and refusal if denied. Keep the draft in the reply
if unsaved. A draft or a ready preview grants no financial approval. Do not
publish terms, invite partners or initiate a settlement while drafting.

### Check draft read limits locally

From the checkout, run the signed Worker test with disposable local data.
Use the pinned versions of Node and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm run build:app
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/draft-policy.test.mjs
```

The owner sponsors a manager with `rattan:draft:read`. The test calls
`rattan.draft.read` with `{"data":{"id":"studio"}}` under a signed sensitive
rule with `max: 1`, `max_per_day: 2` and a block outside those limits. For each
roster size it prints the decision, facts and usage before and after the read. A
separate agent adds a second partner. A second disposable store starts the
reader at zero usage with both partners already present.

To compare builds, also set `RATTAN_BASE_WORKER` to the absolute path of the
previous build’s saved `dist/server` directory. The test also reopens the
same local store across builds to check that the original review, usage and
owner’s draft survive rollback. Switching back restores the previous
measurement for fresh reads. Leave historical decisions and usage intact.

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

An owner’s shared grant covers the whole scope. An admin under the hypothetical roster contract also needs the specific operation granted above. No read scope ingests history.
Drafting a programme uses neither these grants nor publication authority.
Action sync refreshes an existing subject from its bound company service.
Settlement receipts require a prepared batch. Neither is an archive restore.
Restoring an installation archive into empty resources and receiving signed
Stripe deliveries are outside MCP.

## First referral on a new installation

This takes a new programme to its first reward. The agent needs the company's
signed connection and policy answers. The `first_referral` prompt gives the same order.
[tests/first-referral.test.mjs](../tests/first-referral.test.mjs) runs it on synthetic data.
Each write takes the latest `revision` and a fresh `idempotency_key` beside `data`.

1. **Terms.** Complete `rattan.programme.preview` until `status` is `ready`.
   Call `rattan.programme.publish` with the same fields once the owner agrees them.
2. **Partner.** [Invite the partner](#prepare-the-first-invitation) and follow
   `recipientSignIn`. Offer `finance` to a contact who should see earnings and
   `sales` to one who submits introductions. Continue when
   `rattan.partner.read` with `data.inviteId` shows `acceptance`.
3. **Link.** Record the product page with
   `rattan.tracking.observe({kind:"destination", url, evidence})`. Then call
   `rattan.tracking.issue({partnerId, url, expiresAt, requestId})` and give the
   partner `result.href`. The redirect adds nothing to `url`. Give each partner a
   destination your site can recognise, such as your own query value, or
   [map a checkout code](#terms-membership-and-referrals). Otherwise the
   checkout cannot show which link was used. For a personal introduction use
   `rattan.claim.record` in place of steps 3 and 5.
4. **Payment.** Record the verified collection with
   `rattan.source.reconcile({facts:[{id, saleId, kind:"sale", customer, offering, occurredAt, mode:"live", cents, evidence}]})`.
   `id` and `saleId` are the same. `offering` matches the terms exactly.
5. **Checkout.** Record it with `rattan.tracking.observe`, kind `checkout`, using the
   link or code your site verified. Its time is at or before the payment. Then
   call `rattan.tracking.inspect({saleId})` and expect `attributed`. If not, read `reason`.
   For several sales send `{saleIds:[...]}` (1 to 100) here and in step 6. A policy
   that asks the owner then asks once, and the request shows each sale with its
   amount. `sales` holds each outcome and `refused` names a sale that was left out and why.
6. **Reward.** Call `rattan.claim.resolve({saleId})`, then
   `rattan.commission.reconcile({})`. Read `issues`. If the claim arrived after
   the decision, an issue asks you to resolve the sale again.
7. **Read back.** Call `rattan.report.run({mode:"live"})`. `balances.heldCents`
   waits for the hold period and `balances.maturedOutstandingCents` is ready to
   stage. `rattan.payout.prepare` lists anything it cannot stage under
   `withheld`, with the reason in `hold` and the date in `maturesAt`.
   `pending-offset` means the balance waits for a refund that is not due yet and
   takes back commission that already is. That refund is listed beside it with
   its own date. Check this before you tell a partner what the next payment is.
   Preparing pays nothing. The owner approves and initiates payment in finance.

## Prepare the first invitation

Open **Agent tools** from the owner’s workspace. Use the installation's existing
Business pairing and company authority for `workspace.revision` and
`partner.invite`. These take `rattan:workspace:read` and `rattan:partner:manage`
for the owner. The local owner link signs in to the browser. It
does not supply an MCP credential. For a fresh unpaired checkout you can run
`node --experimental-strip-types --test tests/recipient.test.mjs` to exercise
this sequence with disposable Business authority and synthetic identities.

1. Get the intended recipient's own verified address. They need to sign in
   to this installation to accept. Business currently supplies no team roster. A programme offer grants neither a
   Business seat nor a sign-in identity. Step 4 shows how the owner gives access.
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
4. Read `recipientSignIn` beside the result. `active` means the recipient can
   open the offer. On `none` the owner opens **Partners** (`/app/partners`),
   opens the offer and chooses **Give sign-in access**. Rattan mails the recipient a
   single-use link to the offer. The subject is “You're invited to Rattan”, so name that one if you
   announce the mail. If mail is off, the owner sees that link once and passes it on.
   Call `rattan.partner.read` with `data.inviteId` to check again. `lapsed` means a link was
   made and not used in time, so ask the person before the owner makes a new one. If the
   owner’s page fails after the press, the mail may have left. Rattan refuses the same press
   sent again. Reopen **Partners** and look at the mail service before making another link. An agent
   cannot give this access. When several offers wait, the owner ticks up to 25 on
   **Partners** and gives access with one press. The page then names each person who got a
   link, and each offer that got none with the reason.
   To take back an offer nobody accepted, call `rattan.partner.invite` with only its `id`,
   `withdraw: true` and `evidence`. For a changed offer prepare a new one under a new `id`.
   Access follows only from an open offer. It never changes the role of an
   existing account or restores one that was turned off. The link lasts up to
   seven days, even if the offer closes first. Someone who uses it then can sign in and
   read their closed offer, but cannot accept it or see partner records. `inactive` means the owner turned
   sign-in off. The owner can [turn access off](#turn-partner-sign-in-off).
   The result's `delivery.url` opens the named offer. If `delivery.warning` is
   there, the address works only on the computer Rattan runs on, so do not
   deliver it. Once Rattan has its own web address, record that invitation as
   `failed` and prepare a new one with `resendOf`. For a permitted delivery,
   first call `rattan.partner.invite` with the original `id`, `deliveryStatus`
   `unknown` and `evidence` naming the channel. From then on nobody else is handed
   the offer to send. Send it once through the authorised channel, then record
   `sent` or `failed` the same way. If the outcome or its saving is unclear, it may have
   been sent. Do not send it again. Read `rattan.partner.read`, look at the sending
   service and tell the owner. In an isolated trial open the URL in the recipient's own session
   without delivering anything. Signed-out users sign in and return to the offer.
5. Only the contracting party named in the offer can accept that exact version.
   This is the reserved act, because the agent cannot provide another person's
   assent. The agent can read the offer with `rattan.partner.read` and
   `data.inviteId`. After assent, only a separately signed recipient’s agent could call
   `rattan.partner.record_acceptance` with `data.inviteId` and `data.termsId`
   under `rattan:partner:read`. This retrieves the native receipt. The company can
   read the offer with `rattan.partner.read` to see the accepted terms and receipt.
   Recheck the scoped portal before continuing.

### Turn partner sign-in off

To remove a partner's records from their view, end the membership or change its
contacts with `rattan.partner.set_membership`. That leaves their sign-in in place.

Rattan has no page for turning off sign-in. The signed-in owner reads
`/auth/operators` for the person's `id`, then sends a same-origin JSON POST from their own
session. Use `/auth/operator/status` with `{operatorId, status:"inactive"}` for
someone who has signed in, or `/auth/invite/cancel` with `{operatorId}` for an unused
link. An agent cannot do either.

## Which partners have we invited since Monday?

Use the signed company read `rattan.report.recruitment` with
`rattan:report:recruitment`. Business currently signs only for the owner.
[Company delegation](#company-delegation) explains the separate issuer and
roster requirements for an admin. Partner sales and finance cannot use this
read. Existing report, partner and workspace grants give no access to it.

Use `tools/list` to check the grant. These are exact `tools/call` parameters
for the synthetic week starting Monday 14 December 2026 UTC. Add the protocol
metadata shown above. No prior lookup, invitation ID or write key is needed.

```json
{"name":"rattan.report.recruitment","arguments":{"data":{"start":"2026-12-14"}}}
```

Read `structuredContent.result`. The inclusive UTC bounds select **offer
creation** by `offeredAt`. Supply a day or a timestamp ending in Z. Optional
`end` includes the whole day when given as a date. The effective `cutoff` is
at most the read time. Follow-up and membership reflect `asOf`, even for a
past offer window.

| Question | Evidence to read |
| --- | --- |
| Which offers? | Count each `inviteId` once. Check `resendOf`, `termsId`, track, expiry and current status. A prepared offer can still be open. |
| What delivery evidence exists? | `delivery` gives the latest recorded status, its recording time and the number of records. Prepared means no outcome recorded. A recorded send proves neither arrival nor assent. |
| Who accepted? | Count non-null `assent` receipts. Their source and source ID identify the exact invitation, with the recipient's terms version and time. An application, an imported agreement or another invitation cannot supply this receipt. |
| Which partners? | Join on `partnerId`. A receipt identifies the resolved membership. Otherwise use the ID on the offer. `offeredPartnerId` preserves the original offer. IDs starting with `~` are stable comparison references for IDs that could contain private text. |
| Who still has access? | Check the partner's current `membership` and its terms and end date. Null means no matching membership. `recipientHasOfferedRole` checks the current grant on that membership. It cannot establish sign-in access or assent. |
| Who made a first introduction? | Read each partner's `firstIntroduction` and compare its occurrence to the window and receipt. `firstClaim` can be a registration. Neither establishes permission for outreach. |

Firsts use the earliest evidenced `claim.record` submission matching agency
terms and offering across retained versions, ordered by occurrence then claim
ID. Check `recordedAt` for late entries. Drafts, tracking, shadow closes and
milestones do not count. A first can predate a repeat offer. Missing records
leave earlier activity unknown. Do not attribute activity to an invitation.

### Check the counts in the local lab

Run from a frozen checkout with the pinned toolchain. The test creates a
disposable installation, signs the calls and uses the named recipient’s native
form. Mail is disabled. It prints the UTC Monday for the run.

```sh
corepack pnpm@10.12.4 run build:app
RATTAN_BUILT_WORKER=1 node --experimental-strip-types --test --test-concurrency=1 tests/recruitment.test.mjs tests/recruitment-policy.test.mjs
```

- **Original offer** `offer-au` to `stella-media` failed. The resend superseded it. There is no receipt for the original offer.
- **Resend** `again` to `stella-media` went from unknown to sent. The recipient accepted `terms-v1`. The partner registered `reg`, then made introduction `intro`. Membership later ended.
- **Pending offer** `pending` to `iris` is prepared. There is no delivery outcome, receipt, membership or claim.

The three offers cover two partners. One offer has a receipt, one partner
accepted and one made a first introduction in the window. The earlier
registration and a later introduction add no firsts. Ending membership keeps
the receipt and introduction visible.

To check pagination on that same fixture, use the two calls below. Pass
the first response's `revision` and `nextOffset` to continue. On a revision
conflict restart at the first page. Keep the same filters until `nextOffset`
is null. The default limit is 50 and the maximum is 100.

```json
{"name":"rattan.report.recruitment","arguments":{"data":{"start":"2026-12-14","limit":2}}}
```

```json
{"name":"rattan.report.recruitment","arguments":{"data":{"start":"2026-12-14","limit":2,"offset":2},"revision":13}}
```

`pageTotals` covers only the returned offers. Deduplicate partner IDs across
pages, including when counting accepted partners. A fresh read counts one
sensitive record per offer, including resends and pending offers. These pages
measure two and one. An empty page measures zero. Each fresh call uses the
daily allowance. Respect policy refusals. A resumed approval rechecks current
access and policy and cannot admit more offers on the old charge.

To exercise rollback, set `RATTAN_BASE_WORKER` to the absolute path of a saved
pre-change `dist/server` directory for the Worker tests. The lab reopens the
same store on that build, checks the original receipt and tool list, then
reopens it on the new build. Switching back removes the new read. Keep the
store, policy decisions and usage history intact. No data migration is needed.

## Which introductions have no recorded follow-through?

Use the signed company read `rattan.report.pipeline` with the separate
`rattan:report:pipeline` grant. Business currently signs for the owner.
See [company delegation](#company-delegation) for the conditional admin pair.
Partner sales and finance have no access. Other report, workspace and claim
grants do not include this read.

Use these `tools/call` parameters with the protocol metadata above. No prior
lookup or write key is needed.

```json
{"name":"rattan.report.pipeline","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31"}}}
```

Read `structuredContent.result.introductions`. Select
`status="no_recorded_follow_through"` and compare `partnerId` and `claimId`.
The oldest submission comes first, then claim ID for ties. Missing evidence
cannot establish inactivity, contact permission or who should act.

- The inclusive UTC window selects the original submission (`occurredAt`).
  Use dates or instants ending in Z. A date includes the whole day. The
  optional end defaults to the read time and `cutoff` never exceeds it.
  `recordedAt` is the time of entry. `recordedBySubmitter` compares the two
  recorded identities without naming them. Null means the recorder is unknown.
- `ageDays` counts complete 24-hour periods from submission to `asOf`. Progress
  also runs through `asOf`, even for a past window. Elapsed time and the
  attribution window never close a claim.
- Only native, evidenced introductions with matching agency terms and offering
  enter the report, including prior evidence recorded for a partner. Drafts,
  registrations, tracking, migration snapshots, imported report observations
  and shadow closes supply neither introductions nor milestones here.
- `latestMilestone` uses occurrence time. Its ID and recording time help check
  late events. `milestoneCount` counts distinct native IDs. A free-text stage
  appears only as `stage`. Check `transportStatus` for an attempt's recorded
  outcome. Neither field establishes a win.
- `crm.status` follows the native link journal. A withdrawal leaves no active
  link. A verified replacement shows `linked` and `corrected=true`. The journal
  length counts transitions, never additional introductions.

| Status | Evidence |
| --- | --- |
| `no_recorded_follow_through` | No native milestone, link history or live claim dispute on file. |
| `in_progress` | Recorded acknowledgement, qualification, stage, transport attempt or CRM activity. |
| `closed` | An explicit `won`, `lost`, `declined` or `expired` milestone. |
| `contested` | A partner recorded a dispute about this claim on a live outcome. The model retains disputes after a decision changes. This flag makes no ruling. |
| `ambiguous` | Conflicting latest milestones, incompatible closures, later activity after closure or unverifiable milestone or link evidence. Inspect `issue`, `conflict` and `crm.status`. |

Ambiguity takes priority, followed by a recorded dispute. Check
`disputeRecorded` and the milestone independently. Competing claims and billing
events alone cannot establish a dispute about this claim.

With separate company `rattan:claim:read` authority, inspect the current link
and its history by ordinary claim ID. Never prepare delivery for inspection.

```json
{"name":"rattan.claim.read_crm","arguments":{"data":{"claimId":"desk-1"}}}
```

IDs beginning with `~` are stable comparison references for identifiers that
could include private material. Use the original ID from an authorised source
for a separate lookup. The report omits addresses, URLs, free text, CRM
references, sales and amounts. It creates no assignment, contact or credit.

### Continue a page and reproduce the sales read

The first call below returns `revision=7` and `nextOffset=1` in the initial
two-partner lab. The acknowledged claim is on page one and the untouched
claim is on page two. Use the actual revision and offset from your response.
Continue until `nextOffset` is null. Keep the same window and limit. A positive
offset requires the workspace revision. On change restart from page one.

```json
{"name":"rattan.report.pipeline","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31","limit":1}}}
```

```json
{"name":"rattan.report.pipeline","arguments":{"data":{"start":"2026-03-01","end":"2026-03-31","limit":1,"offset":1},"revision":7}}
```

`pageTotals` covers only that page. The default limit is 50 and the maximum
is 100. Each fresh read charges one sensitive record per returned introduction,
zero on an empty page. An approval binds the arguments and revision, including
the first page. Resume the same call under the same consent and current policy.
An unchanged approved page incurs no second charge. A changed revision requires
fresh approval even when the count stays the same.

From a pinned frozen install, run the following in the local lab. To exercise
rollback too, set `RATTAN_BASE_WORKER` to an absolute path containing a saved
copy of the original build's `dist/server` before running the tests.

```sh
corepack pnpm@10.12.4 run build:app
RATTAN_BUILT_WORKER=1 node --experimental-strip-types --test --test-concurrency=1 tests/pipeline.test.mjs tests/pipeline-evidence.test.mjs tests/pipeline-policy.test.mjs
```

The first report finds `iris` / `desk-1` without progress and `stella-media` /
`studio-2` acknowledged. After qualification, withdrawal and correction, a
repeated win and a late earlier stage, the same March call still returns two
introductions. Only `desk-1` is closed. Its latest milestone is `winner` and
the current CRM link is the replacement. The tests use synthetic evidence,
disabled mail and blocked outbound requests.

For undo, isolate traffic and resolve pending pipeline approvals on the
version that understands them. Pause agents and restore the complete prior
Worker with the current keys and latest retained stores. Keep grants,
revocations, approvals, reviews, usage,
audit, replay history and every programme revision intact. Check that the
pipeline tool is absent and the corrected link still reads back under separate
authority. Reopening on the updated build restores the read. No migration or
reposting is needed.

## Terms, membership and referrals

1. Use `programme.preview` and `programme.publish` for dated terms. The two tracks can share a programme ID. Retain the exact accepted version for each partner. A fixed bounty with the full reversal rule reverses entirely on any reduction in eligible revenue. A prorated bounty follows the remaining share. Percentage fees round half up to USD cents on the remaining eligible basis. Distinguish a proposed change from an agreed amendment.
2. Use `partner.set_membership` for historical membership with acceptance evidence or to reconcile an authorised application with its verified identity evidence. A named applicant uses an active installation session to read an approved application. An agent would need separate applicant sponsorship for `partner.read` with `data.applicationId`. The application URL uses `/partner/invitations?applicationId=…`. It follows the same native assent and receipt path as an invitation. Never infer contact permission from a registration. To record a judgement use `{applicationId, formId, partnerId, name, email, role, termsId, outcome, evidence}` with `outcome` of `pending`, `approved` or `declined`. Approval also needs `identityEvidence` and gives no membership. Then call `partner.invite` with the same `partnerId`, `name`, `email`, `role`, `termsId` and `applicationId`, its own `id` and an `expiresAt`.

   When the agreement moves a partner to another level, call `partner.set_membership` with `{id, termsId, changedAt, evidence}`, then `commission.reconcile`. Give each level its own programme and terms version, with the same track and offering. Payments from `changedAt` on earn the new rate and use its hold and minimum, also from customers the partner already has. Earlier payments keep theirs, and each customer still earns for as long as the terms it came in under. A change recorded late also reaches customers introduced since `changedAt`. Customers under another agreement or offering keep their own terms.

   If only new customers should earn the new rate, publish the new terms and call `partner.invite` with their `termsId` for each partner instead. Until the named recipient accepts and the new terms take effect, even new referrals keep earning under the earlier agreement. A first offer alone earns nothing. Check `partner.read` for acceptance. Never treat publication, an invitation or silence as assent. If the earlier agreement ends, record the agreed end of membership. An unanswered offer does not stop credit.

   Existing customers keep their agreement on renewals. For new customers the same links and codes follow the terms in force when used. A consented click before the change keeps its earlier terms even if checkout comes later. Each product and track keeps its own terms. A new link uses the last agreement in force and `tracking.issue` has no product selector. Issue each product’s links while its terms are current, before the next acceptance, and check the returned `termsId`. Keep working links when the partner accepts another product.

   When a partner leaves, call `partner.set_membership` with `{id, endedAt, evidence}` once that time has passed. A date still ahead is refused. Its contacts lose access, new customers earn it nothing and what it has earned stays owed. Customers it brought who first paid before `endedAt` still earn for it until their last month under its terms. One who had not paid by then earns it nothing. If the agreement ends that too, add `laterPayments: "none"`. Payments from `endedAt` on then earn it nothing, and an earlier payment still earns, however late you record it. What was already posted stays owed. Check with the partner first which of the two you agreed. For a partner who already left, send its same `endedAt` with `laterPayments`, and `"earn"` to undo it. Then run `commission.reconcile`. The report names such payments as `after_partner_left`.

   A partner may ask you to delete everything about it. Pay what it is owed, record that, then end the membership. Its contacts lose access. Do not invite it again. No tool here deletes a partner. The name, the addresses and the record of what it earned stay in Rattan’s history. Tell the owner so before anybody promises the partner more, and let the owner decide what to answer.
3. Use `claim.draft` for preparation. Use `claim.record` for an evidenced introduction or registration. Include the source ID, customer, offering, partner ID, original actor, occurrence time and evidence. With separate signed sponsorship a named sales contact could submit through its own `rattan:claim:manage` grant. Use the recipient's own `partnerId` and `actor` email. Finance and competing contacts cannot submit those claims. A company agent can record prior evidence with the original submitter, who can be any contact of that partner, and add evidenced milestones. A partner's own entry counts from when it was entered, whatever date it gives. It earns nothing once a payment of that customer was on file, also when that payment is recorded again or an older one is added later, and a rival's claim that was entered or evidenced sooner ranks ahead. `claim.explain` shows that time as `countsFrom`. When the company holds evidence of the earlier introduction, it records the introduction itself under a new ID and runs `claim.resolve` again. For an authorised introduction, the agent checks sharing permission, prepares the disclosure, sends through the permitted channel and checks its outcome.
4. After qualification, deliver to the authorised CRM. Use `claim.link_crm` with the matching external and read-back references and distinct delivery and read-back evidence. A win is a milestone. A collected payment is separate.
5. For attribution, use `tracking.observe` with kind `destination`, a permitted HTTPS product URL and evidence. Issue a link through `tracking.issue` and share its `href`. Register a provider-observed code with kind `code` before `tracking.map_code`. For a verified checkout record its kind, ID, sale ID, timestamp, evidence and code or first-party link reference. When a buyer came by one partner's link and used another's code, send both in one record, because the terms decide which earns. If only one was recorded, observe the sale again with the other and the same `occurredAt`, then repeat `tracking.inspect`, `claim.resolve` and `commission.reconcile`. The credit moves and money already posted to the first partner is taken back. If a recorded code or link is wrong, send the whole right checkout with the same `saleId` and `occurredAt`, new evidence and a `reason`, then repeat the same three calls. The record keeps what stood there before. `alreadyInPayouts` names what of that sale is already listed or paid. Money that went out stays out and comes off the first partner's later payouts. The right partner's share is withheld as `collection-reserved` until that sum has come off, or the payment is recorded as failed or returned, so tell the owner. A click requires consent and an observed click time. Inspect the sale with `tracking.inspect`. The redirect sets no browser storage.

### Check earlier credit across two products

After updating from v0.1.35, look for partners who accepted a new version or a
second product. Compare their acceptances and effective dates with checkouts,
introductions and payments for **both** products, including sales left without
credit. The update itself posts nothing. For example, if a partner accepted
15% for new payroll customers after earning 20%, then accepted 10% for tax,
the partner earns 15% on a new payroll buyer using the old code. A renewal
for an earlier payroll customer still earns 20% within its term. A new tax
sale earns 10%.

1. Start with `rattan.report.run` and `rattan.claim.explain`. Check the original
   evidence even if there is no warning. A decision already credited can stand.
   Check any manual correction with the owner before changing it.
2. For each verified checkout run `rattan.tracking.inspect({saleId})` again.
   It can replace an uncredited claim made under superseded terms. A link
   issued too late cannot supply missing evidence. Leave the sale unattributed
   if no other eligible evidence exists.
3. Run `rattan.claim.resolve({saleId})` for each affected first payment and
   renewal, including introductions. Check the customer, offering and claim
   before posting. Use the current revision and a fresh write key at each step.
4. Check `rattan.commission.preview({})`, then `rattan.commission.reconcile({})`
   once for the open sales. Check `issues` and `rattan.commission.explain`
   against each rate, refund and past receipt. Reconcile differences only.
   A $25 refund on a $100 sale at 15% leaves $11.25. Keep any settlement
   already recorded and hold disputed amounts out of payment.

### Refuse credit for a partner's own business

The company decides who is eligible under its terms. When its evidence shows
that a partner owns the customer it sent, or that the company already had an
open opportunity with that customer, exclude the claim. A `declined` status
alone closes the referral and leaves credit unchanged.

1. Call `rattan.claim.record({id, claimId, status:"declined", exclusion, since, occurredAt, evidence})`
   with `rattan:claim:manage`. Use `exclusion` of `self_referral` or
   `existing_opportunity`. `since` is the UTC time the ownership or the
   opportunity began, at or before the claim. `occurredAt` is when you
   established it. A `self_referral` covers that partner alone, so another
   partner's eligible claim can still win. An `existing_opportunity` covers
   every later claim on the same customer and offering.
2. Call `rattan.claim.resolve({saleId})` for every sale to that customer for the
   offering, renewals included, then `rattan.commission.reconcile({})`. A reward
   already posted is reversed by a new entry. Money already settled stays
   settled, and the difference is carried. Until a sale is resolved again,
   `rattan.commission.preview` lists it under `issues`.
3. Read `rattan.claim.explain({saleId})`. The candidate's `reason` names the
   exclusion and `history` keeps both decisions. The partner sees the reason
   for its own claim and can still record a dispute.

If the evidence was wrong, call `rattan.claim.record` with a new `id`, the same
`claimId`, `status:"acknowledged"`, `reinstates` set to the exclusion's `id`,
`occurredAt` and `evidence`. Then repeat step 2. Both records stay on file.
Releases up to v0.1.26 apply an exclusion and ignore its withdrawal, so check
reinstated claims before resolving them on an older build.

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

**Earlier delegation rollback drill (v0.1.12 to v0.1.11).** Keep receipt recording paused on both older builds. Stop agent traffic and keep the latest
database, including the policy and replay records. Roll back the Worker and
its recorded door copy together to v0.1.11. It denies delegated company
operations and may list tools outside the current grant. Use the owner’s
primary to check the three CRM events and original settlement. Recheck held
work, consent and Stop before resuming. Never restore a stale ledger or use
an intermediate policy build that can trust a retained roster after
`team=null`.

To reproduce, save the release’s `dist/server` before rebuilding. Set
`RATTAN_POLICY_BASE` to its absolute path when running the synthetic journeys
above. They reopen the same local D1 stores on the release and current builds
and check the corrected link, settlement and Stop.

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

### Follow a referral cohort through first payment and refunds

Open **Reports** as the owner. Set **From** and **Through** for referral intake,
then **Outcomes through** for follow-up. The track selector filters the activity
lists. The cohort covers named introductions and registrations. To follow March
referrals through April, enter March 1 and March 31, 2026 for the activity
period and April 30, 2026 for the outcome cutoff. Select **Update**.
Leave the third date blank for the original activity report and CSV.

For the same read through MCP, use the [signed door](#company-delegation) with
`rattan:report:read`. These are exact `tools/call` parameters, with the protocol
metadata as above. The second call returns CSV. No write key or management
grant is required.

```json
{"name":"rattan.report.run","arguments":{"data":{"mode":"live","start":"2026-03-01","end":"2026-03-31","outcomesThrough":"2026-04-30"}}}
```

```json
{"name":"rattan.report.export","arguments":{"data":{"mode":"live","start":"2026-03-01","end":"2026-03-31","outcomesThrough":"2026-04-30"}}}
```

For busy cohorts, company managers can use the [signed cohort pages](../docs/agent-surface.md#page-through-cohort-outcomes)
for a bounded read. Add `data.cohortPage` to `report.run` only.
Page totals cover the whole cohort. The examples here retain the full report.

Keep `structuredContent.revision` with the answer. In `structuredContent.result`,
`totals` and `cutoff` still describe activity through the period end. For
instance, a qualification this month on last month's claim counts there.
Read `cohort.totals`, then `cohort.groups` by programme, offering and partner.
Use `cohort.referrals` for individual claim IDs, terms versions, milestones,
credit outcomes and payments. Use the `cohort_` CSV records for this analysis.
Adding activity rows to cohort rows would count some events twice.

Before ranking or paying partners, [read `refundCheck`](#check-refunds-that-may-be-one-return)
in the company activity report. With `outcomesThrough` it checks timing alone
and stops at the activity cutoff, even if the cohort follows refunds for longer.

| Question | Counting rule |
| --- | --- |
| Which referrals entered? | One evidenced named claim ID with matching agency terms and an occurrence in the inclusive intake window. Registrations and introductions have separate counts. Clicks, codes, links and drafts stay outside this denominator. |
| Which qualified or won? | Each count uses distinct claim IDs with that evidenced milestone through `cohort.cutoff`. Repeated milestones, a later stage or a lost opportunity do not erase an earlier event. A free-text stage, a CRM link and a billing dispute win cannot establish a CRM win. Neither milestone proves payment. |
| Which converted for an offering? | `firstOfferingCount` counts referrals credited with the first positive canonical collection for an exact customer, offering and mode. Search all earlier history, including outside the period and partner. Only one claim can receive that credit. Inspect `anchorSaleId` for a prior or unassigned collection. |
| Which were new customers? | `firstCustomerCount` counts only the earliest observed positive collection for the same exact customer across **all** offerings and programmes in the mode. Ties use sale ID order. Look for `firstCustomer: true` and trace `firstCustomerSaleId`. `payingCustomerCount` counts distinct customers among credited referrals in each group. The same customer may appear in several groups, so use the overall distinct count. |
| What repeated? | `attributedSaleCount` equals `firstOfferingCount` plus `repeatPaymentCount`. Eligible repeats retain the first decision, including when no separate renewal decision exists. A conflicting, excluded or out-of-term repeat adds no attributed amount. The activity `saleCount` uses individual sale decisions and may differ. |
| What was refunded? | `firstRefundStatus` describes the offering's first payment. `partialFirstCustomerRefundCount` and `fullFirstCustomerRefundCount` restrict that test to new customers. Each payment also has its own `refundStatus`. Sum succeeded refunds once per fact ID, capped at that collection. A fully returned first payment stays a historical conversion even if a repeat remains paid. |
| What remains? | `afterRefundsCents` subtracts refunds from collected USD cents. `netBasisCents` also reflects opening, losing or winning disputes under the recognition rules. A dispute alone cannot be a refund. Posting, commission maturity and partner settlement are independent. |

**Check returned credit.** In the activity report, count a sale ID once under
its recorded decision, even if credit changed several times. For a reconciled
sale, follow `basisLineIds` to the signed entries for the current claim.
A reversal of the sale cancels gross basis. A reversal of a refund cancels
that adjustment. In the CSV, sum `attributedGrossBasisCents` and
`attributedBasisAdjustmentsCents` on the in-period `commission_line` rows.
A refund-only period can therefore have negative basis and zero new sales.
`netCommissionCents` includes all posted changes in the period.

For a USD 100 sale at 20% with USD 25 refunded, returning credit to the
introduction leaves one sale, USD 75 basis and USD 15 commission. A full
refund leaves a verified zero and preserves the historical first payment.
If `basisReconciled` is false, the report excludes that basis from totals.
Check exceptions and outstanding adjustments before treating a zero as final.
A `stale_credit_decision` means the stored winner disagrees with the decision
history or current evaluation. The cohort withholds that credit until resolved.

Under terms with `precedence: "code"`, a code used at checkout ranks ahead of
another partner's earlier link since v0.1.32. Before, the earlier of the two won.
A sale decided before keeps its credit and commission, but shows this code when
the two rules differ. Compare `current` and `evaluated` in `claim.explain` for its
first sale. To credit the code, call `claim.resolve` with that `saleId`. To keep
the link, add `claimId` and `evidenceId`, both the ID of the claim under
`current`. Then resolve the customer's later sales and run `commission.reconcile`.
Settle it before the customer pays again, because that next payment earns nobody
commission until you do.

**Tell inherited credit from a decision of its own.** A renewal can earn from the
first sale’s decision. The cohort then counts it as `inherited_repeat`. The
activity report counts only sales that were decided themselves and lists the
renewal as `sale_without_effective_claim`. For a $160 sale less a $40 refund and
an $80 renewal at 15%:

| | Activity `saleCount` and basis | Cohort payments and basis | Net commission |
| --- | --- | --- | --- |
| Renewal inherits the first decision | 1, $120 | 2, $200, `inherited_repeat` | $30 |
| After `claim.resolve` for the renewal | 2, $200 | 2, $200, `explicit_repeat` | $30 |

Neither count is wrong, and deciding the renewal posts nothing new. Say which one
you quote, and never add them.

**Reconcile the evidence.** Follow `payments[].saleId`, `firstSaleId` and
`adjustments[].factId`. For example, the owner can use these calls privately
with `rattan:commission:read` and `rattan:claim:read`, respectively. Each
requires its own scope beyond `rattan:report:read`.

```json
{"name":"rattan.commission.explain","arguments":{"data":{"saleId":"inherited"}}}
```

```json
{"name":"rattan.claim.explain","arguments":{"data":{"saleId":"first"}}}
```

Match the current first decision, claim and terms to the explanation. Compare
the sale cents plus each signed `basisDeltaCents` with the remaining basis.
The explanation can include later facts and pending entries. Compare only
facts through the requested cutoff on the same revision. The cohort uses
recognition before posting. It never resolves credit or posts a line.
Where a decision is missing, ambiguous, unassigned or unsupported, inspect
`cohort.coverage.excludedSales` and the ruling before taking action. An unresolved
count describes referrals without established credit, including recorded
no-award decisions. It does not imply an open dispute.

**Coverage and timing.** Both date bounds are required with `outcomesThrough`,
which must reach at least the period end. Use inclusive ISO UTC instants or
whole UTC dates. Both cutoffs stop at the current time. This is event time
under today's evidence and decisions. A delayed earlier collection can change
which payment was first. A correction can change credit on a rerun. This read
cannot reconstruct what was known on a former date. In the company view,
`cohort.coverage.observedSaleCount` counts positive canonical sales through the
cutoff across the mode. It equals attributed sales plus the number of excluded
sales, including those outside the cohort. Check excluded referrals, exceptions,
intervals and late counts. Late counts compare known recording, mapped receipt
and decision timestamps for included events with the follow-up cutoff.
Unknown receipt times include historical closes and Stripe projections.
Check the activity exceptions and `source.inspect` for feed gaps, excluded
currencies and unprojected evidence. Native amounts are USD cents only.
There is no currency conversion. Repeated deliveries share a canonical ID.
Different IDs and customer aliases cannot be merged by name. Completeness
remains unknown. Observed credit cannot establish incremental impact.

**Modes and privacy.** The live cohort excludes introductions created by the
historical close. Shadow and test are simulations. They include named claims
considered in that mode through cutoff, plus historical introductions in
shadow. Their selected populations cannot measure live conversion. Operational
named milestones remain live. Separate migration snapshots stay outside this
report. A cohort request omits evidence prose, actor and contact fields and
customer identifiers. Use opaque references in IDs. Keep detailed explanations
private. With separate signed sponsorship, finance supplies its own
`partnerId` on either report call. Any partner filter restricts the view to
that membership, withholding company firsts, rival outcomes and uncredited
sale references. Inherited payments require visible posted lines for every
fact. Use own `lineIds` with `commission.explain`. Sales cannot read reports.

**Local proof and undo.** After the pinned frozen install and `pnpm run build:app`,
run the [synthetic journey](../tests/conversion.test.mjs) with the built Worker.

```sh
RATTAN_BUILT_WORKER=1 node --test --test-concurrency=1 tests/conversion.test.mjs
```

The lab records four March sales and four cohort claims with wins. By
April 30, five credited collections represent three first offering payments,
two repeats and **two first customers**. One customer's first payment was
partly returned and one fully returned. USD 235 collected less USD 115
refunded leaves USD 120. The journey compares the raw book, explanations,
signed report, owner page and CSV. To verify undo, set `RATTAN_BASE_WORKER`
to a saved absolute path to the prior build's `dist/server` and repeat the
command. The test reopens the same disposable store on both builds.

Omit `outcomesThrough` for an activity report alone. Before rollback, isolate traffic and enable Business Stop. Restore the complete v0.1.15 Worker with current keys and the latest stores. Preserve decisions, revocations, grants, usage, replay, audit, receipts and the full journal. Omit outcomesThrough. Quarantine returning credit from reporting and settlement because the prior build can show zero basis beside valid commission. Recheck original decisions and signed lines on the corrected build before reopening. Never repost or repeat a payment.

## Check which materials are still usable

After a correction or a withdrawal, find out for each partner what may still be handed out. [Compare two invented kits offline](../MATERIALS.md) first if this is new to you.

1. Write down what each pack needs: kind, `id` and version of every item. Rattan does not know this list and does not report a missing item.
2. Call `rattan.portal.read_partner_view` with `{partnerId, role: "sales"}` for each partner. Compare `materials` with your list.

   | In the kit | Do this |
   | --- | --- |
   | `issues` is empty, version as on your list | Use it. |
   | `issues` is empty, another version | Find out which version the partner should have. |
   | `expired` or `unsupported` | Leave it out. Since v0.1.39 `text` is `null` here, as `url` was before. |
   | On your list, not in the kit | It was never published for this partner, was moved to another one, or the partner has left. The pack is incomplete. |

3. Ask each partner to replace the copies it already has. Rattan sends nothing and recalls nothing.

**Correct an item.** Call `rattan.portal.publish_material` with the same `kind` and `id`, a new `version`, every other field again, and `expectedVersion` with the version it has now. Repeat `partnerId` and `termsId` too. Without them the item goes to every partner.

**Withdraw an item.** Do the same with `expiresAt` set to the present time. Then read the view again and look for `expired`. There is no delete, and the earlier version does not come back.

- Under another `kind` or `id` the old item stays on offer.
- If your policy asks the owner first, the old item stays on offer until the yes. The request names the title, version and source, but not the expiry. Say in the source that it is a withdrawal.
- The file stays at its address. Take it down yourself, after checking whether another kit uses the same one.
- Materials in action cases come from [your case service](#connect-the-action-source). Withdraw them there as well.

**In a list you edit or merge by hand**

- **Same time.** Of two versions with exactly the same `publishedAt`, the later row counts. If the withdrawal stands above its original, the original is offered. Ask who published them and date the withdrawal correctly.
- **Two contents under one version.** The kit stops with `Material version reused with a different date or content`, and a newer version does not clear it. Keep the original list and correct a copy. If one of the two rows names another partner’s kit, that kit can miss the item without a warning, so compare it with its packing list.
- **A missing or invalid field.** This stops every kit, not only the one it belongs to.
- **An older list** cannot know about a later withdrawal. Check its last date.

## Close and corrections

Reconcile payments using the canonical collection reference. Inspect the underlying source before accepting a mapping. Review the account, offering, timing, evidence and applied precedence with `claim.explain` and `claim.resolve`. Run `commission.preview` before `commission.reconcile`. Inspect the basis and signed adjustments in the resulting statement. An unresolved claim belongs with the agent until evidence establishes credit.

A refused company call answers `invalid_arguments` with the command's own `reason`, such as `Payout cutoff is in the future`. Correct the call and send it again. A partner's refusal gives no reason, because the reason could name another partner's record.

### Run a working week and a month end

[tests/programme-week.test.mjs](../tests/programme-week.test.mjs) runs an invented
company with twelve partners through the signed door. It judges four
applications, refuses a self-referral, settles two claims on one sale, stops an
approved reward after a refund, explains a smaller payment and closes October.
Set `RATTAN_WEEK_TRACE` to a file path to keep each call and answer.

```sh
RATTAN_BUILT_WORKER=1 node --experimental-strip-types --test tests/programme-week.test.mjs
```

For the owner's summary call `rattan.report.run({mode:"live", start, end})`.
`totals.netCommissionCents` is what the period cost and `totals.netBasisCents`
what partners brought after refunds. `byPartner` splits both. `balances` covers
all time through the cutoff, so it includes earlier months. A sale with no
credited claim is left out of `totals` and listed in `exceptions`.

### Settle an introduction against an affiliate code

[tests/partner-outcome.test.mjs](../tests/partner-outcome.test.mjs) runs this sequence through the signed door.

1. Publish both tracks for the same offering with `programme.publish`, both with `precedence: 'introduction-code-link'`, or `'introduction'` if no link competes with a code. Record each membership with `partner.set_membership`. To give partners the sale reference, basis and reason on their statements, publish `portal.publish_material` with kind `settings` and `statementSharing: 'detail'`.
2. Record the agency's introduction with `claim.record` (kind `introduction`, original actor, time and evidence). The affiliate claim comes from checkout evidence. Issue the link and map the provider code before the sale. Record the collection with `source.reconcile`. Then call `tracking.observe` with kind `checkout` and the code, followed by `tracking.inspect`. The returned `claimId` is the affiliate's claim.
3. Call `claim.resolve`, then `claim.explain`. Each entry in `candidates` has the claim's time, `termsId`, evidence, `outcome` and `reason`. The losing claim's reason names the precedence rule and the claim that was credited. `history` records when the ruling was made and who made it.
4. `commission.reconcile` posts the earned entry. A refund recorded later through `source.reconcile` gets its own entry on the same `saleId` and `claimId` after the next `commission.reconcile`. Keep the original fact IDs on replay, even when evidence arrives out of order. [Check a shadow close first](#check-a-later-refund). A refund or dispute that was received for a sale and cannot be counted yet, for example because it covers part of a taxed payment, stands in `issues` with its id. The partner's payout waits until you record the cents without tax under that id, or 0 if nothing is missing.
5. `payout.prepare` opens one batch for the payable balance. A second ID for the same balance is refused with `already reserves this balance`. When nothing is payable, the batch carries no entries and offers zero, and `withheld` lists what is held back, such as a refund after settlement.
6. Use `portal.read_partner_view` with `{partnerId, role: 'finance'}` to see exactly what that partner sees. `finance.balance` gives commission, adjustments, settled and outstanding amounts. Each item's `adjusts` names the entry it reduces. `unstatedItemIds` lists entries that are not yet on a statement, such as a refund after settlement. A negative outstanding amount comes off later earnings if the terms carry refunds forward. Under `manual-review` a refund [waits for the company](#review-a-refund-after-the-partner-was-paid). Rattan never moves money.

### Export one prepared batch

The company can allow private inspection while blocking sending and moving
money. Decide who may inspect statements and grant `rattan:payout:inspect`
explicitly on the signed MCP connection. An existing `rattan:payout:manage`
grant cannot open statements through this tool. Leave inspection ungranted
if the company wants to keep access closed. Inspection grants no authority
to prepare, deliver, approve, pay or mark paid. Only the owner approves and
initiates payment in finance.

1. Check [company authority](#company-delegation), Pause and Stop. Get the
   prepared batch ID and current numeric revision from the company or
   `rattan.workspace.read` under its own grant. If a new preparation is needed,
   that separate job uses `rattan:payout:manage` and `rattan.payout.prepare`
   once after reconciliation with `data: {id, partnerId, mode, cutoff}`,
   the current `revision` and a unique `idempotency_key`.
2. Call `rattan.payout.export` with the current revision and a fresh key.
   The door records the decision and uses the key to recognise retries.
   Inspection leaves the programme revision unchanged. Only the original
   batch ID goes in `data`. For example, a batch called
   `march-close` prepared at revision 7 takes these arguments.

   ```json
   {"data":{"id":"march-close"},"revision":7,"idempotency_key":"inspect-march-1"}
   ```

3. Each fresh inspection counts as one sensitive record. Three inspections
   of a USD 15 batch use three sensitive records, zero recipients and zero
   money allowance. In the request, check the partner, the full prepared
   amount (USD 15.00), the last day and the evidence version. A partial
   settlement changes the evidence while the prepared amount stays the same.
   Review follows inspection. Approval holds the statement until the chosen
   person agrees to this inspection alone.
4. Match `result` to the intended partner, mode, cutoff, lines and receipts.
   Check `stale`, `changes`, `withheld`, `pendingTransfer`, `supersededBy` and
   `availableToSubmitCents`. Test and shadow statements offer zero. Stop on
   any mismatch, hold or unresolved attempt. Reconcile the original evidence
   before continuing. Never create a replacement to bypass a reservation.
5. After a lost reply retry the identical call and key. A completed replay
   returns historical evidence, subject to current access and policy, and
   adds no usage. After a revision conflict or changed approval, recheck
   the preparation and request a fresh export with the current revision
   and a new key. [Record only verified finance outcomes](#record-an-external-payout-receipt)
   and export again to reconcile the balance.

**Earlier decisions.** Old exports retain their original rules, reviews and
usage, including any daily money and recipient counts. Replaying one requires
the current inspection grant and checks current policy against the original
facts. Do not reuse a pending approval as new permission. Check the old request
in `/agents`, decline obsolete work and request a fresh inspection if authorised.

**Read the evidence.** On approvals and reviews, **Financial actions** and
**Commitments** show the saved policy measure. A measure of 1500 USD cents
reads as USD 15.00. Earlier exports can measure the whole programme’s exposure
or one verified batch. A partner’s zero can protect private balances. None of
these figures proves what was paid. Check the statement and finance receipts.
If the page says **unit unknown**, verify the original record before deciding.

For an offline upgrade check, keep separate copies of the built `dist/server`
from v0.1.14 and from the private inspection build before the display fix.
After rebuilding, exercise the [export](../tests/export-policy.test.mjs)
and [receipt](../tests/receipt-policy.test.mjs) journeys on disposable stores.

```sh
RATTAN_BUILT_WORKER=1 RATTAN_BASE_WORKER=/path/to/v0.1.14/server \
  RATTAN_DISPLAY_BASE_WORKER=/path/to/inspection/server \
  node --test tests/export-policy.test.mjs tests/receipt-policy.test.mjs tests/owner-evidence.test.mjs
```

**Return to v0.1.14.** Pause exports, enable Business Stop and isolate agent
traffic. Revoke new inspection grants. Reconcile management grants (including
delegations), prior usage and pending decisions. Decline obsolete requests
and check outstanding attempts against finance before switching builds.

Restore the complete v0.1.14 Worker with the current keys and latest store.
Keep revisions, receipts, policy, grants, revocations, approvals, reviews,
audit, replay and daily usage. This restores export under management grants
and the old policy measures for partner records, one external recipient and
the full verified batch in USD cents. It restores the old captions too.
A display of `1,500 USD` can mean USD 15.00. No export sends instructions,
moves money or settles a balance. Keep exports paused until the corrected
build is back and authority and evidence have been checked again. Never
rewind data or repeat a transfer.

### Record an external payout receipt

Only the owner approves and initiates payment in the finance system. Recording
evidence in Rattan changes the books and grants no payment authority. Never
treat a file, draft or request as payment. When a provider reserves a step for
someone else, give that person the exact permitted step and reason, then
independently verify the result before continuing.

1. Use [company authority](#company-delegation) and the signed MCP door.
   Preparation and receipt recording use `rattan:payout:manage`. Prepare the
   eligible balance once with `rattan.payout.prepare`. If the answer has `undecided`,
   those payments point to this partner and are not in the sum, because nobody settled who
   earns them. Resolve them first or tell the owner that they are left out. For an existing batch,
   [inspect privately](#export-one-prepared-batch) under `rattan:payout:inspect`
   using `rattan.payout.export` with `data: {id}`. Both calls require the current
   numeric workspace revision and an idempotency key. Match the original ID,
   partner, mode, cutoff, USD cents, prior receipts and pending transfer to
   finance. Shadow and test batches offer zero for submission.
2. Read the actual outcome from finance. Call `rattan.payout.record_receipts`
   with the returned revision, a fresh `idempotency_key` and
   `data: {id, batchId, status, cents, evidence, occurredAt}`. Use the immutable
   event ID, the original batch ID, a retrievable transfer reference in
   `evidence` and UTC event time. Each new status needs its own event ID.
   Keep the same transfer reference for updates to one attempt. The batch
   determines the book. Omit mode and currency. Stop and reconcile missing,
   contradictory, ambiguous or non-USD records before trying again.
3. For `settled`, enter only the newly settled gross USD cents. If the
   provider reports a cumulative total, verify the previous credits and
   subtract them first. Supply optional verified `feeCents` separately.
   For `submitted` or `unknown`, use the declared amount or zero if unreported.
   As soon as finance has submitted the transfer, record `submitted`. The batch then
   offers nothing more to pay. If the outcome or its saving is unclear, the money may
   have left. Do not pay again. Inspect the batch, ask finance and tell the owner. After finance verifies the unpaid
   remainder will never settle, record `failed` with zero cents.
   When the bank sends back a transfer already recorded as settled, record
   `returned` with the same `evidence`, its whole settled amount, the date it
   came back and `returnEvidence`, the bank’s own line for the return. The
   batch owes that amount again and the partner sees the return. Record the
   repeated transfer on the same batch with its own reference. To leave the amount to the next batch, record `failed` with zero
   cents on the returned reference. A batch whose unpaid remainder already moved to a later
   one takes no return. Pay the same amount again in finance and keep the
   bank’s line. The transfer already recorded then stands for that payment.
   A transfer larger than the amount still outstanding is refused. Record the outstanding
   amount with that transfer’s reference and keep the rest in a list of your own. The
   owner takes it off the next payment by hand or asks for it back.
4. The money rule measures the **whole prepared batch** in USD cents on each
   fresh call, including partial and zero-amount status updates. A USD 15
   batch measures 1500 against a USD 50 maximum of 5000. Sales in any book
   add nothing to this measure. Two admitted updates on that batch count 3000
   towards a matching daily limit, even if only 400 cents settled. Other
   operations under that rule also count. Respect review and approval.
   In approvals and reviews, compare **Financial actions** (USD 15.00 for
   the full batch) with the event (Paid: USD 4.00 for this partial receipt).
   An approval covers only this recording against the evidence reviewed.
5. After a lost reply, repeat identical arguments and key. Current policy and
   access still apply. A completed replay is historical and reserves no new
   usage. A new key starts a fresh policy decision. After a conflict or
   changed approval, inspect the current batch again before deciding whether
   any event is still missing. Check `receipts`, `settledCents`,
   `outstandingCents` and `pendingTransfer` on a fresh export. A late refund
   can remove availability while leaving the original reservation intact.
   Record verified late evidence against that batch. The next batch applies
   adjustments against what actually settled.

#### Record money that already left

A partner who leaves can hold a balance under the minimum or still in its waiting time, and
the owner often pays it by hand at once. Record that payment in one call with
`rattan.payout.prepare` and `data: {id, partnerId, mode: "live", paid: {cents, evidence, occurredAt}}`.
Leave out `cutoff`, which is then the time of the payment. It covers everything earned up to
that time and settles it together with its statement, so nobody can pay the batch again.

- A smaller payment leaves the rest owed for the next batch, under the usual minimum and waiting time.
- A payment above what the partner is owed is refused with both amounts. Refunds count first, and commission earned later is not included.
- After a move, a balance left at the old tool is covered next. `paidAtOldTool` says how much and what is still open there.
- An open batch for the partner still has to be paid or closed first. Record a payment for it with `payout.record_receipts`.

If the bank returns the transfer, record `returned` on this batch as usual. The part that went to a balance at the old tool stays recorded as paid.

The [signed receipt journeys](../tests/receipt-policy.test.mjs) run locally
after a build with `RATTAN_BUILT_WORKER=1 node --test tests/receipt-policy.test.mjs`.
For an offline rollback rehearsal, set `RATTAN_BASE_WORKER` to the absolute
path of the earlier build's saved `dist/server`. The test reopens one disposable
store on both builds.

Before rolling back to v0.1.12, enable Business Stop and isolate agent traffic.
Restore the complete v0.1.12 Worker with the same keys and latest store. Keep
all revisions, receipts, pending decisions, audit history, grants, revocations,
replay records and daily usage. Check statements and decisions against finance.
Keep receipt recording paused on v0.1.12 because its policy calculation includes
unrelated sales. Never repeat a transfer. After restoring the corrected build,
recheck authority and reconcile pending attempts before lifting Stop.

### Review a refund after the partner was paid

Terms with `adjustmentRule: "manual-review"` say that the company looks at a
refund that arrives after the commission was paid. Since v0.1.38 Rattan holds
that refund and leaves the partner’s other earnings alone. With
`carry-forward` it comes off the next payout, and there is nothing to review.

A 20% agreement, $20 paid on a $100 sale, then a $25 refund and a new $50 sale:

| | `manual-review` | `carry-forward` |
| --- | --- | --- |
| New entries | −$5 and +$10 | −$5 and +$10 |
| Next statement offers | $10 | $5 |
| Report, `owedCents` | 1000 | 500 |
| Report, `manualReviewCents` | 500 | 0 |

Only the part above what is still unpaid on the same sale is held. Before
anything was paid, a refund simply lowers that commission.

1. Record the refund with `source.reconcile` under its own stable ID, then run
   `commission.reconcile`. Sending the same fact again returns `added: 0` and
   posts nothing. If the sale came from a shadow close,
   [check that first](#check-a-later-refund).
2. Call `rattan.report.run({mode: "live"})` and read `exceptions`.

   | Code | Meaning | Amount on the line |
   | --- | --- | --- |
   | `refund_manual_review` | Held. No payout has taken it off. | `manualReviewCents` |
   | `refund_manual_review_offset` | The settled batch in `batchId` already took it off, usually on v0.1.37 or earlier. | `appliedManualReviewCents` |

3. Call `rattan.commission.explain({lineId})` with the `recordId`. Note the
   refund’s fact ID, the rate and the original entry. Match the refund with the
   billing tool.
4. **Reconcile with the partner before any payout to that partner.** Show the
   original statement, the refund and the amount, and for a past deduction the
   batch that took it. The owner decides. Keep the decision and the partner’s
   answer in your own records under the line and batch IDs.
5. Prepare the payout. `withheld` names the held refund with `manual-review`.
   Finance pays the statement in full, or waits.

**What Rattan cannot do here.** It never settles a review. No action records
the outcome, takes an agreed amount off or gives a past deduction back.

- The refund stays listed after you have agreed. Your own record says that it is done.
- If the partner owes you money, settle it outside Rattan. Paying less than the statement leaves the rest owed.
- If you owe the partner a past deduction, pay it outside Rattan and keep the bank’s line. Rattan refuses it as more than is owed.
- Never correct a real refund to zero or add an invented record to clear the list. That changes what the partner earned.
- `owedCents` leaves the held refund out. `pendingCents`, the Reports page and the partner’s own page take all of it off, so in the example the partner reads $5 outstanding beside a statement of $10.
- Only refunds are held. A corrected sale amount or a dispute after payment still comes off later payouts, whatever the terms say.

### Read the advice on rival claims

`commission.preview`, `commission.reconcile` and `payout.prepare` add `alsoClaimed`
when another partner has a claim to a sale that earns. `partnerId` has the credit
on record. Each entry in `alsoClaimedBy` names a rival, its claim and why it does
not earn. Since v0.1.38 a partner who lost the sale is no longer named as credited
when its refund is reversed, and a renewal past its term is left out.

It is advice. It holds no payment, settles no dispute and changes no credit. If a
reason says that the terms **would credit this claim**, read
`rattan.claim.explain({saleId})`, let the owner decide, then run `claim.resolve`
and `commission.preview` before anybody is paid. A claim counts as a rival only
under the same customer and offering, written the same way. No `alsoClaimed`
therefore does not prove that nobody else has a claim.

### Find partner disputes after a restart

Start with `rattan.claim.disputes` and the separate company grant
`rattan:claim:disputes`. Business currently signs for the owner. See
[company delegation](#company-delegation) for the conditional admin pair.
Partner contacts cannot list disputes. This read needs no workspace access,
sale ID, submission date or write key. The introduction pipeline misses
registrations and affiliate claims.

Use these `tools/call` parameters with the [MCP headers and metadata](#company-delegation).

```json
{"name":"rattan.claim.disputes","arguments":{"data":{}}}
```

Inspect `structuredContent.result.disputes`. Each row represents one retained
partner submission on a live sale. Check `occurredAt` in UTC, `claimKind`
(code, link, introduction or registration), `claimId` and `saleId`. Billing
chargebacks, refunds, test sales and shadow history stay out of this list.
The retained book must link the submission unambiguously to its claim,
partner and original sale. Ending a membership preserves that history.

- First review rows with `laterDecisionAt: null`. This means there is no
  strictly later dated decision on file considering that claim on that sale.
  A tie, an undated entry or a ruling on another collection cannot establish
  later activity. The field makes no claim about work outside Rattan.
- The remaining rows show the latest such decision time through `asOf`.
  Check the original history before doing anything again. A later decision
  alone proves neither resolution nor entitlement or payment. A new submission
  about the same claim can still need attention.
- Within each group the oldest challenge comes first, with journal order
  breaking ties. Keep each `disputeRef` with its submission. The page omits
  identities, evidence text, reasons and amounts. It grants no communication,
  decision, dispute filing or payment authority.

**Open one sale.** Use separate company `rattan:claim:read` permission for
`rattan.claim.explain`. Copy the selected row’s entire `disputeRef` into
`data.disputeRef` as the only field in `data`. This link identifies the
original sale even if its ID is masked. It confers no permission. A value
beginning with `~` in either ID field is for comparison only. Never submit
one as a lookup or write target. Ordinary sale IDs also work directly.

```json
{"name":"rattan.claim.explain","arguments":{"data":{"disputeRef":"<copy the entire disputeRef from this row>"}}}
```

Compare the returned revision with the page, then check the submission in
`disputes` against `history` and the recorded decision. Use a fresh read
after a change. A replayed write is a historical receipt. Partners keep
their own `partnerId` and original `saleId` route only.

**Continue a page.** Use the response’s `structuredContent.revision` and
`result.nextOffset` until the offset is null. The default limit is 50,
maximum 100. A positive offset requires the revision. Restart from page one
on any revision change. A fresh page costs one sensitive record per returned
submission, zero if empty. Owner approval binds the exact arguments and
revision, even on page one. Resume unchanged with the same consent and
`requestState` under current access and policy without a second charge.
A changed page needs fresh approval even when the count stays the same.

### Reproduce dispute discovery and undo in a local lab

After the pinned frozen install, save the prior build’s `dist/server` as
`$HOME/rattan-before` to exercise the upgrade and undo. From the changed
checkout run the following with synthetic identities and the built Worker.

```sh
corepack pnpm@10.12.4 run build:app
RATTAN_BUILT_WORKER=1 RATTAN_BASE_WORKER="$HOME/rattan-before" \
  node --experimental-strip-types --test --test-concurrency=1 \
  tests/disputes.test.mjs tests/disputes-access.test.mjs tests/disputes-policy.test.mjs
```

In the returning-manager journey the following calls find a code challenge
on `payment-408` and an introduction challenge on `payment-409`. Substitute
the actual revision and next offset outside this fixture.

```json
{"name":"rattan.claim.disputes","arguments":{"data":{"limit":1}}}
```

```json
{"name":"rattan.claim.disputes","arguments":{"data":{"limit":1,"offset":1},"revision":18}}
```

The owner records a correction on the first sale separately. At revision 19
the old continuation fails. Restarting with empty data puts `payment-409`
first. Open the original `payment-408` case again with its `disputeRef` and
separate permission. Verify both decision entries and the one retained
challenge. Do not repeat the correction.

For undo, isolate traffic, reconcile outstanding holds on this build and
pause agents. Restore the complete signed v0.1.20 Worker against the latest store
with current keys. Keep the journal, reservations, claims, decisions, submissions, replay
receipts, approvals, reviews, audit, policy, usage, grants, retirements and
revocations. Confirm Pause, Stop and withdrawn access before reopening.
Discovery and the link selector disappear on the previous build. The
original sale ID still works with authorised `claim.explain`. Restoring the
new Worker restores discovery without a migration, rewind or repeat action.

### Dispute a lost referral after settlement

Use signed MCP `tools/call` with the `rattan.` prefix. The arguments below show
`data`. For each write add the caller's latest `revision` and a fresh
`idempotency_key` alongside `data`. Retry an uncertain call with the same
arguments and key. Respect Pause, approvals and the current contact role.

Steps 1 and 2 require separate signed partner sponsorship. With current Business access the partner uses their own native portal. The owner cannot submit the partner’s dispute.

1. **Partner finance** calls `portal.read_partner_view({partnerId})`. With detail
   sharing, each own claim lists the live decisions' `saleIds`, including losses.
   Summary and sales views omit these references. If a reference is missing,
   ask the programme contact for the permitted reference. Never guess IDs.
2. Call `claim.explain({partnerId, saleId})` for the relevant sale. Check the
   outcome for your claim and use this read's opaque revision for
   `claim.record_dispute({partnerId, saleId, claimId, evidence})`. Supply a
   nonblank evidence reference of at most 2,000 characters, the limit for every
   text a partner enters. One contact can enter 20 disputes about a sale until
   the company decides it differently. Read back your submission in `disputes`.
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
   only when authorised to prepare a batch. If another partner with an eligible claim or
   an open dispute wants one of its sales, `alsoClaimed` names them, their claim and why it
   does not earn. `commission.preview` and `commission.reconcile` say the same earlier, and the
   owner reads it in the request. It stops nothing. A collection already settled to
   another partner is withheld as `collection-reserved` until it has come off that partner’s
   later payouts, or its payment is recorded as failed or returned. In this case the new
   credit is outstanding and unstated. The partner can verify the amount in
   `finance.items` but cannot inspect the other settlement or release the hold.
   A matured commission alone does not authorise another payment.

## Move an existing programme

Follow [Move an existing programme](move-in.md). The `rattan.migration.*` tools
preview a full export, compare it with independent totals and make it live at
an agreed cutoff. `/app/import` compares one historical sale.

`rattan.migration.activate` without `carry` records the cutover only. The
applied rows then stay as history, and no partner, link, code or balance is
live. These tools never change hosted routing, send a message or move money.

## Restore

Retain the prior application revision and take a private backup before changing routing. Restore into an empty copy with matching schema and private settings. Compare partner IDs, entitlement, each adjustment and all open or settled references, then verify the current role and access restrictions. Reconcile any finance activity after the cutoff against its original references before resuming.

## Shadow comparison through MCP

Call `rattan.claim.reconcile_shadow` with the same evidence as the signed-in form. Supply strings for `programme`, `offering`, `terms`, `customer`, `agency`, `intro`, `affiliate`, `code`, `sale` and `refund`. Use YYYY-MM-DD for `accepted`, `introduced`, `sold` and `returned`. Use a percentage string for `rate`, the agreed positive whole number of days for `window`, and decimal USD strings for `amount` and `offset`. These form inputs are converted to integer cents at intake. Use the returned sale ID with `rattan.commission.explain`.

### Check a later refund

**The close already includes the sale and one refund.** Compare it with
[billing](#carry-payments-from-a-billing-tool) at the same UTC cutoff. Never
import one full history over the other or add their totals.

Try the [synthetic example](../tests/close.mjs) in a fresh book with
`amount: "160.00"`, `rate: "15"` and `offset: "40.00"`. The first close and
an identical repeat both give $24 less $6, or **$18**.

1. Read `rattan.commission.explain({saleId})` with the returned ID. Match
   `sale.evidence` to `payment-408`. In `facts`, find the refund by its
   `evidence` (`refund-034`), date (March 15) and amount (4000 cents).
   The close generates a `shadow-` ID for each fact. Match the refund's `id` to
   `lines[].factId` for the posted −600 cents. Check `pending` and `issues` too.
2. Read `rattan.source.inspect({})` at the same revision. The close creates
   no mapped receipts. Here `mappedReceipts.total` is zero but the `shadow`
   rows in `totals` count one sale (16000 cents) and one refund (4000).
   Compare references, counts and sums with billing for all sales in scope.
   **Stop before writing** if the refund is present or its identity is unclear.

Using the displayed shadow `saleId` and `customer` with `refund-034` as a
**new fact ID** in `rattan.source.reconcile` counts that refund again despite
identical evidence. Even after `claim.resolve`, preview can show another
−600 cents with no issue. Since v0.1.41 [`refundNotices`](#check-refunds-that-may-be-one-return)
names such a pair. Verify each refund independently.

| Evidence for the $160 sale | Refunds counted | Remaining basis | Commission after posting |
| --- | --- | --- | --- |
| Original close or identical repeat | 1 × $40 | $120 | $18 |
| Same refund entered under two IDs by mistake | 2 × $40 | $80 | $12 in error |
| Original refund plus `refund-035` on March 20 | 2 × $40 | $80 | $12 |

For a distinct second refund, send **only that fact** to `rattan.source.reconcile`
in `data.facts`. Use the sale's `saleId`, `customer`, `offering` and `mode: "shadow"`
with `kind: "refund"` and the new refund's stable `id`, `evidence`, UTC `occurredAt`
and eligible `cents`. Check `rattan.commission.preview({saleId})` and source
totals again. Stop on any mismatch. Review `rattan.commission.preview({})`
before posting with `rattan.commission.reconcile({})`, which covers the
whole programme. Read the explanation again to verify the signed lines.

**What mixed IDs cannot tell you.** A shadow close and a billing record share the
evidence reference, never the fact ID, and Rattan compares IDs.

- A second **sale** for the same customer within a day returns the notice
  `possible_duplicate`. A second **refund** gets no notice in that answer. Look for
  it with [the reads that compare refunds](#check-refunds-that-may-be-one-return).
- Repeating a call is safe only with the ID it had before. Keep the `shadow-` IDs
  and the billing IDs, and write down which pairs are the same event.
- `mappedReceipts` never lists what a shadow close recorded. An empty list does
  not mean that no refund is counted.
- Shadow and live totals are separate books. Never add them. A shadow statement
  offers nothing to pay.

No total proves that both sides match. Before any payout, compare the refunds one
by one with the billing tool and settle open questions with the partner.

**Undo a verified duplicate** by [correcting only the mistaken mapped fact](#carry-payments-from-a-billing-tool)
to zero cents with its ID, reason and evidence. Keep the shadow refund.
If already posted, preview should show +600 cents to restore $18 here.

**Check source replay separately** in a fresh book with the same terms and
introduction. Record both facts through `source.reconcile` using `payment-408`
and `refund-034` as their IDs. After resolving and posting, resubmitting the
unchanged facts returns `added: 0`. Preview has no new lines and commission stays at $18.

### Check refunds that may be one return

Since v0.1.41 four reads name refunds that may be one return under two IDs, in
`refundNotices`. **No figure changes by it.** Both IDs count until you withdraw one,
and nothing is blocked.

| Read | Refunds it compares | Notices it lists |
| --- | --- | --- |
| `rattan.source.inspect({})` | All on file in every mode, credited to a partner or not | 50 a page, up to 200 with `limit`. Go on with `offset` |
| `rattan.commission.preview({})`, or with `saleId` | Those in the commission calculation, posted or not. Sales without credit are missing | First 10 |
| `rattan.commission.explain({saleId})` | The same for one sale, beside all its `facts`, `lines` and `pending` | First 10 |
| `rattan.report.run({mode: "shadow"})` | Those in one mode and period, for the company only. Without `mode` it reads live | First 10 |

`total` is the number of notices, also of those not listed. A notice stands for one
sale and one amount. It names up to five refunds, and `refundCount` counts them all.
The statements, `report.export`, cohort pages, `payout.prepare` and the answers of
`source.reconcile` and `commission.reconcile` do not carry it.

**Before ranking or paying partners**, read `refundCheck` in the company's `report.run`
result, even when `refundNotices` is absent. It is there since v0.1.42.
`refundCount` counts positive refund facts visible in the selected mode and activity
period through `cutoff`. Earlier rows that support balances, later cohort outcomes and
withdrawn refunds are excluded. Partner finance, CSV and cohort pages omit this check.

- With `references: "included"`, the check can use exact references as well as timing.
- With `partnerId`, `outcomesThrough` or both, `references: "withheld"` means only
  timing can trigger `refundNotices`. The result tells you nothing about whether references match.
- The report's commission holds posted entries only. A second ID or a withdrawal that is
  still pending has not changed it yet.

**Which partner figures need checking?** Since v0.1.43, when the company filters by `partnerId`,
`refundCheck.referenceReview` appears if two or more visible refunds on one sale
have the same positive amount. Look for `saleCommissionCents` and each refund's
`postedCommissionCents`. Both count only this partner's posted lines in the activity
period. A `null` means there was no such line. Check `pending` separately.
The amounts alone cannot tell you whether the references match or how many
returns took place. A timing notice can cover the same IDs.

`referenceReview.total` counts sale and amount groups. It shows the first 10
groups, newest first, and `omitted` counts the rest. Each group shows up to
five IDs and counts all its refunds in `refundCount`. To find every group, take
the report's `facts` with `inPeriod: true`, `kind: "refund"` and positive `cents`.
Group them by `saleId` and `cents`. A sale can appear in more than one group,
so count its commission only once.

For example, two $30 refunds against a $200 shadow sale at 20% leave **$28**
posted. If the IDs are dated 72 hours apart, timing alone gives no notice.
The partner filter shows the $28 sale commission and two $6 deductions for review.
An ordinary company read covering both flags them if their references match.
With two genuine returns the partner keeps $28. If billing confirms a single
return, correcting the mistaken entry and posting restores **$34**. That
reverses the ranking against a partner earning $31.

**What triggers `refundNotices`.** The refunds have the same sale, mode and amount. In addition they
lie less than 24 hours apart (`within24Hours`) or carry exactly the same `evidence`
(`sharedEvidence`). Neither proves anything.

| It names, although all is right | It misses, although one return counts twice |
| --- | --- |
| Two real returns of the same amount within a day | Different amounts, such as one with tax or one split in two |
| Two real returns recorded with one order number as `evidence` | 24 hours or more apart with different references, or one reference written in two ways |
| | Entered on two sales, or the sale itself is there twice |
| | One of the two lies outside `from` and `to` or the report’s period |
| | With `sourceId`, refunds that did not come from that source, such as those of a shadow close |
| | In a report for one partner or with `outcomesThrough`, pairs that share only the reference |

1. Follow `refundCheck.next` even if no pair was flagged. With company permission,
   read `rattan.source.inspect({})` separately without `sourceId`, `from` or `to`.
   If `refundNotices` is present, start at offset 0 and add `refundNotices.items.length`
   to `offset` after each page until you reach `refundNotices.total`. This total
   covers all partners and modes. Match the mode, sale and refund IDs from your
   report. Even this check can miss a duplicate. Hold each figure under review.
2. For each sale behind the figures, take `saleId` from the report's facts or a notice
   and read `rattan.commission.explain({saleId})`. Check posted `lines` and `pending`.
   Under `facts` each refund has its `evidence`, `occurredAt` in UTC and `cents`.
3. Compare **every** refund ID, including those beyond the first five, with the
   original billing records. Check each reference, UTC time, amount and the number
   of refunds for the payment. Hold disputed payouts.
   - **One return.** Withdraw only the mistaken mapped entry with
     [`source.reconcile` corrections](#carry-payments-from-a-billing-tool) at zero cents, with
     its ID, reason and evidence. Keep the `shadow-` refund.
   - **Two returns.** Change nothing. The notice stays, so write down that you checked the pair.
   - **Not clear.** Change nothing, go on holding the figure and ask whoever keeps billing.
4. Read `lines` and `issues` in `rattan.commission.preview({})`, post with
   `rattan.commission.reconcile({})`, which covers the whole programme, and read the explanation again.

**Posted or pending.** In `preview` and `explain` each refund in a notice shows
`postedCommissionCents`, the net of its posted entries, and `pendingCommissionCents`, what the
next posting would add. Below zero is a deduction. The $40 refund of the $160 sale above,
entered under a second ID by mistake:

| Step | Close’s refund, posted | Second ID, posted | Second ID, pending | Posted commission |
| --- | --- | --- | --- | --- |
| Entered | −600 | 0 | −600 | $18 |
| Posted | −600 | −600 | 0 | $12 in error |
| Withdrawn | −600 | −600 | +600 | $12 in error |
| Posted again | −600 | 0 | 0 | $18 |

**The notice is gone from the third row on**, while the correction is still pending. You then see
the +600 under `lines` in the preview and under `pending` in the explanation. Do not take the
missing notice as settled before you have posted. What was already paid out stays settled, and
the difference is carried as an adjustment.

### Read a corrected refund before it posts

Since v0.1.40 the owner’s shadow statement and its preview list **Refunds on file**
under each sale credited to that partner. Recording or correcting a refund posts
nothing by itself, so read this before you use a figure.

| On the statement | What it means |
| --- | --- |
| `$31.20 (was $46.00)` | The refund was corrected. The second amount is the one it replaced. |
| `Withdrawn (was $9.60)` | The refund was corrected to zero. |
| `Sale basis needs reconciliation` | Refunds and posted entries differ. The balance holds posted entries only. |
| `Reconciled sale basis` | The posted entries match the refunds on file. |
| `Paid after its earning period` or `Paid after its partner left`, with `No commission applies` | This payment earned nothing under its terms. Its refund changes no commission and nothing is due to be posted. |

A $260 sale at 12.5% has refunds of $18 and $46, and $24.50 is posted. The second
refund is corrected to $31.20. The balance stays at $24.50 until you post, then reads
**$26.35** on a basis of $210.80.

1. Compare every refund on file with the billing tool by reference, date and amount.
   **The same refund under two IDs is counted twice**, also when the basis is reconciled,
   and the statement does not warn you.
   [Look for pairs and correct a verified duplicate](#check-refunds-that-may-be-one-return) first.
2. Read `lines` and `issues` in `rattan.commission.preview({})`. Stop at anything you cannot explain.
3. Post with `rattan.commission.reconcile({})`. It covers the whole programme and adds
   entries. Earlier ones stay.
4. Open the statement again. Use its figures once it shows a reconciled basis.

A corrected sale amount without any refund gets no notice here, and live and test
statements do not have this section. Step 2 shows those differences too.

## Action evidence

### Find my retained handoffs

Use the signed company read `rattan.handoff.cases` with its own
`rattan:handoff:cases` grant. Business currently signs for the owner. See
[company delegation](#company-delegation) for the conditional admin pair.
Partner sales and finance roles have no access. A handoff management grant
does not include this read. The read grants no write or dispatch authority.

After a restart use these `tools/call` parameters with the protocol metadata
above. No ID, write key, source connection or prior revision is needed.

```json
{"name":"rattan.handoff.cases","arguments":{"data":{}}}
```

Read `structuredContent.result.cases`. The first preparation records the
sponsoring actor who owns the case. Another computer for that same actor can
resume. A later preparation or contribution by someone else cannot transfer
ownership. Other actors’ cases, plans synced without a first preparation,
source-only work, removed records and claims without handoffs cannot be
found here. Unsynced changes at the source remain unknown.

Verified completions come last. Within each group the earliest prepared
deadline comes first, then case ID. `dueAt` comes from the last preparation.
`overdue` marks an unverified case at or past that deadline at `asOf` (UTC).
`planChanged` means the last synced plan differs from the last preparation.
Check this flag even for an open attempt. Only a recorded verification can
complete the case. Syncing evidence alone leaves the recorded state intact.

| State | What to check with separate authority |
| --- | --- |
| `verify_original` | Reconcile the original `attemptId`. A reservation, submission, unknown result or failure requires verification even if the plan changed. Never start another dispatch from this page. |
| `waiting_for_contribution` | Check the existing request for evidence from the actual speaker. A missed deadline can also require a contact check while `waitingForContribution` stays true. |
| `plan_changed` | Recheck the new plan with `handoff.prepare`. The old packet is stale. |
| `needs_contact_check` | Verify current restrictions. After an attempt, a repeat requires terminal evidence of absence and a fresh clear check covering the original attempt. |
| `prepared`, `needs_contribution` | Inspect the current packet before further work. Preparation can write. |
| `blocked`, `skipped`, `completed` | Respect the restriction, ban or verified outcome. No follow-up tool is proposed. |

`nextTool` names a separately controlled operation. Use the ordinary
`caseId` there. A reference beginning with `~` replaces an unsafe ID such as
a phone number or free text. Compare it across pages only. Recover the
original from an authorised source before any follow-up. The page omits
contacts, notes, routes, evidence text, claim and financial details. It
makes no assignment, changes no claim and never calls the action service.

### Reproduce the signed read and undo in the local lab

From the pinned frozen install run these tests with synthetic data, disabled
mail and blocked outbound requests. To exercise undo, set `RATTAN_BASE_WORKER`
to the absolute path of a saved copy of the original build’s `dist/server`.

```sh
corepack pnpm@10.12.4 run build:app
RATTAN_BUILT_WORKER=1 node --experimental-strip-types --test --test-concurrency=1 tests/cases.test.mjs tests/cases-policy.test.mjs
```

The first journey reserves `try-8` for `intro-8` and restarts. The empty-data
call finds `verify_original` with `attemptState="reserved"`. The same call
after a reported failure and a changed plan still identifies `try-8`.
In this synthetic journey only, the existing management tools can sync
delayed proof at revision 14 and record it at revision 15. Always take
the actual workspace revision and matching evidence ID from the responses.

```json
{"name":"rattan.handoff.sync","arguments":{"data":{"caseId":"intro-8"},"revision":14,"idempotency_key":"lab-sync-late-8"}}
```

```json
{"name":"rattan.handoff.record_outcome","arguments":{"data":{"caseId":"intro-8","evidenceId":"late-8"},"revision":15,"idempotency_key":"lab-record-late-8"}}
```

Read again after each step. The result stays `verify_original` after sync
and becomes `completed` after recording. A replay of the reservation still
describes the historical attempt. It never authorises another dispatch.

In the separate three-case journey the first page at revision 12 finds
`missed-1` and `changed-3`. The second finds `speaker-2` waiting for the
speaker. Use the response’s `revision` and `nextOffset` until the latter is null.

```json
{"name":"rattan.handoff.cases","arguments":{"data":{"limit":2}}}
```

```json
{"name":"rattan.handoff.cases","arguments":{"data":{"limit":2,"offset":2},"revision":12}}
```

The default limit is 50 and the maximum is 100. A positive offset requires
the revision. Restart from page one after any revision change. Each fresh
page charges one sensitive record per returned case, zero for an empty page.
An approval binds even the first page to the revision and arguments. Resume
with the same consent and `requestState` under current policy without a
second charge. Changed pages need fresh approval even at the same size.

For undo, isolate traffic, resolve pending case approvals on this version
and pause agents. Restore the complete signed v0.1.19 Worker with the latest retained
stores and current keys. Keep the journal, reservations, evidence,
replays, grants, revocations, usage, reviews, approvals and audit history.
Confirm Pause, Stop and revoked access before reopening. Check that the
case read is absent and the original reservation is intact. Restoring the updated Worker makes the same cases visible again.
No migration, data rewind or repeat dispatch is needed.

### Connect the action source

For action cases, bind the company’s authorised case service as `RATTAN_ACTIONS`. The adapter reads only the service binding’s `/cases/{caseId}` endpoint. `handoff.sync` accepts a case ID and imports the scoped plan, materials and observed evidence [specified by the adapter](../src/rattan/actions/index.ts). Partner notes and provider text cannot change that authority. After `handoff.prepare`, persist the reservation with `handoff.assign`. Use the permitted external channel and reconcile the original attempt with `handoff.record_outcome`. An unknown result, or an outcome that could not be saved, may have been sent. Do not repeat it. Read `handoff.cases`, look at the sending service and tell the owner. The same `handoff.assign` call hands out its packet once. After the attempt is verified, that call returns its original receipt, which is no reason to send again.

## Billing intake

For a historical comparison, use the shadow form or configure a mapped source. Direct Stripe intake is optional and disabled by default. For an already authorised endpoint use `source.configure` with its source ID, provider `stripe`, account, endpoint kind (`direct` or `connect`), mode (`test` or `live`) and price mappings. Add mappings in batches of up to 1,000. Existing mappings are immutable across batches. The private Worker binding `RATTAN_STRIPE_WEBHOOK` holds a JSON object containing `sourceId`, `account`, `mode` and the endpoint signing value in `secret`. Keep that value out of agent calls and source control. POST deliveries to `/api/rattan/stripe` must carry a valid timestamped signature for the raw body. Inspect outstanding discrepancies with `source.inspect` before closing the period. A billing delivery cannot initiate a payout.

### Carry payments from a billing tool

An agent with read access to the company's billing tool can carry each payment
itself. Neither tool needs a connection to the other. If you already ran a
[shadow close](#check-a-later-refund), check what it includes before using these IDs.
[tests/carried-billing.test.mjs](../tests/carried-billing.test.mjs) runs these steps on synthetic data.

| In the billing tool | In `source.reconcile` |
| --- | --- |
| A payment was collected | A `sale`. Use the payment's own id for `id` and `saleId`, every time. Never record its invoice id as well. |
| Amount | `cents` for the programme's offering, after discounts and without tax. On a taxed invoice, leave out the tax. |
| Plan or price name | The programme's `offering`. Map every plan the terms cover to that one name. The owner decides which plans those are. |
| An upgrade or renewal was paid | Another `sale` with its own payment id. It earns under the first sale's terms while the renewal term lasts. |
| Money was returned | A `refund` with its own id, the `saleId` of that payment and `cents` without tax. |
| A charge failed or an invoice is unpaid | Nothing. Record the sale once a payment exists. |

1. Read `notices` after each `source.reconcile`. `possible_duplicate` names other
   sales to the same customer within a day. `offering_without_terms` means the
   sale can earn nothing. `claim_written_differently` means a claim writes this
   customer or offering another way, such as `Alder Ltd` beside `ALDER LTD.`, so
   the sale earns nobody anything. `claim.resolve` repeats it in `nearClaims`, and
   the owner reads it in the request. If it is the same customer, withdraw the
   sale and record it as the claim writes it. None of these blocks the record. A payment that Stripe
   delivers after you recorded it by hand is named by `commission.preview`,
   `commission.reconcile` and `payout.prepare` under `notices`, and by
   `source.inspect` under `possibleDuplicates`.
2. Run `claim.resolve` for every sale, renewals included, so that `report.run`
   counts its collection as well as its commission. Then run `commission.reconcile`.
3. To fix an amount recorded in error, send
   `source.reconcile({corrections:[{id, cents, reason, evidence}]})`. Zero cents
   withdraws a record that should not exist. The old amount, reason and author
   stay on the receipt. `commission.reconcile` then posts the difference as a new
   entry. An amount already settled stays settled, and the difference is carried
   as an adjustment. If the result lists a sale under `issues`, run
   `claim.resolve` for it and reconcile again. Withdrawing a customer's first
   sale can change who earns the next one. Correct a refund together with its
   sale if it would exceed the new amount. To undo a correction, send the
   earlier amount. Only the amount of a record made with `source.reconcile` can
   be corrected. For a wrong customer, offering or date, withdraw the record and
   record it again under a new id. Release v0.1.26 keeps corrected amounts but
   ignores their history, so its reports flag the corrected sales.
4. At the end of the period call `source.inspect({from, to})`. `totals` counts
   sales and refunds without tax, whether or not a partner earned credit. Compare
   both the totals and the payment ids in `mappedReceipts` with the billing tool.
   Add tax to one side or remove it from the other. A total cannot name a missing payment.
