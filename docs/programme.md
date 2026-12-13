# Running a partner programme

Start with the person authorising the work, the relevant programme, the source systems and their cutoffs. Use only access already granted. Check current company policy and Pause at execution. If an adapter is missing, use a permitted export or provider interface. Verify the saved result independently. Never route a prohibited promotion to another person.

## Agent calls

Use the installation’s signed MCP transport. Tools begin with `rattan.`. The owner’s agent can call `rattan.workspace.revision` with an empty object to check freshness without reading business data. Read `rattan.workspace.read` after a reconnect. It returns the revision and the IDs used by other tools. The response to a successful tool call contains `revision` and `result`. Supply the operation fields as an object under `data`. For mutations include the latest `revision` and an `idempotency_key` at the same level as `data`. A repeated key must identify the same call. A concurrent close invalidates the previous revision.

Keep provider accounts and identity documents outside Rattan. Use IDs instead of names to match customers. Evidence references belong to the business and must remain retrievable. Never include API keys, sign-in links or payment credentials.

## Terms, membership and referrals

1. Use `programme.preview` and `programme.publish` for dated terms. The two tracks can share a programme ID. Retain the exact accepted version for each partner. A fixed bounty with the full reversal rule reverses entirely on any reduction in eligible revenue. A prorated bounty follows the remaining share. Percentage fees round half up to USD cents on the remaining eligible basis. Distinguish a proposed change from an agreed amendment.
2. Use `partner.set_membership` for historical membership with acceptance evidence. A prepared invitation requires delivery through an authorised channel. Only the partner can give new assent. The recipient’s agent can inspect an offer through `partner.read` using just `inviteId` or `applicationId`. Send the recipient to the installation’s `/partner/invitations` page with that query parameter. The contracting party must personally accept the displayed version. Afterward call `partner.record_acceptance` with that source ID and `termsId` to retrieve the verified receipt. The tool cannot create consent. Never infer contact permission from an account registration.
3. Use `claim.draft` for preparation. Use `claim.record` for an evidenced introduction or registration. Include the source ID, customer, offering, partner ID, original actor, occurrence time and evidence. Preserve the actual submitter when recording an earlier event. For an authorised introduction, the agent checks sharing permission, prepares the disclosure, sends through the permitted channel and checks its outcome.
4. After qualification, deliver to the authorised CRM. Use `claim.link_crm` with the matching external and read-back references and distinct delivery and read-back evidence. A win is a milestone. A collected payment is separate.
5. For attribution, use `tracking.observe` with kind `destination`, a permitted HTTPS product URL and evidence. Issue a link through `tracking.issue`. Register a provider-observed code with kind `code` before `tracking.map_code`. For a verified checkout record its kind, ID, sale ID, timestamp, evidence and code or first-party link reference. A click requires consent and an observed click time. Inspect the sale with `tracking.inspect`. The redirect sets no browser storage.

## Close and corrections

Reconcile payments using the canonical collection reference. Inspect the underlying source before accepting a mapping. Review the account, offering, timing, evidence and applied precedence with `claim.explain` and `claim.resolve`. Run `commission.preview` before `commission.reconcile`. Inspect the basis and signed adjustments in the resulting statement. An unresolved claim belongs with the agent until evidence establishes credit.

Prepare a batch from eligible unpaid entries. The finance system owns disbursement. Deliver only within current authority. Read actual item outcomes from the provider and use `payout.record_receipts` to record them. Preserve the external ID on retries. Reconcile any unknown outcome with that same provider before considering a replacement. Never treat a file, draft or request as payment. When a provider requires someone else to act, give that person the exact permitted step and reason, then independently read back the result and resume.

## Restore

Retain the prior application revision and take a private backup before changing routing. Restore into an empty copy with matching schema and private settings. Compare partner IDs, entitlement, each adjustment and all open or settled references, then verify the current role and access restrictions. Reconcile any finance activity after the cutoff against its original references before resuming.

## Shadow comparison through MCP

Call `rattan.claim.reconcile_shadow` with the same evidence as the signed-in form. Supply strings for `programme`, `offering`, `terms`, `customer`, `agency`, `intro`, `affiliate`, `code`, `sale` and `refund`. Use YYYY-MM-DD for `accepted`, `introduced`, `sold` and `returned`. Use a percentage string for `rate`, days for `window`, and decimal USD strings for `amount` and `offset`. These form inputs are converted to integer cents at intake. Use the returned sale ID with `rattan.commission.explain`.

## Action evidence

For action cases, bind the company’s authorised case service as `RATTAN_ACTIONS`. The adapter reads only the service binding’s `/cases/{caseId}` endpoint. `handoff.sync` accepts a case ID and imports the scoped plan, materials and observed evidence [specified by the adapter](../src/rattan/actions/index.ts). Partner notes and provider text cannot change that authority. After `handoff.prepare`, persist the reservation with `handoff.assign`. Use the permitted external channel and reconcile the original attempt with `handoff.record_outcome`. An unknown result requires read-back before a repeat.

## Billing intake

For a historical comparison, use the shadow form or configure a mapped source. Direct Stripe intake is optional and disabled by default. For an already authorised endpoint use `source.configure` with its source ID, provider `stripe`, account, endpoint kind (`direct` or `connect`), mode (`test` or `live`) and price mappings. The private Worker binding `RATTAN_STRIPE_WEBHOOK` holds a JSON object containing `sourceId`, `account`, `mode` and the endpoint signing value in `secret`. Keep that value out of agent calls and source control. POST deliveries to `/api/rattan/stripe` must carry a valid timestamped signature for the raw body. Inspect outstanding discrepancies with `source.inspect` before closing the period. A billing delivery cannot initiate a payout.
