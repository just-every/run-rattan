# Rattan target product contract

## Product target

Rattan is an open-source workspace for a small B2B software company to run affiliate sales and agency introductions under the same programme, with a partner portal and a record of why each commission is owed. It replaces Rewardful or FirstPromoter plus the spreadsheet used for agency referrals and settlements, and covers the bring-your-own-partners portion of PartnerStack. The company owns the programme terms, referral identities and commission history. Its payment provider, finance system and CRM continue to own their records.

| | |
| --- | --- |
| Category | SaaS affiliate management and B2B referral partner management |
| Incumbents a buyer switches from | Rewardful and FirstPromoter for subscription affiliates, PartnerStack for B2B referrals and registered opportunities, a spreadsheet and CRM for the combined workflow |
| Up-and-comers it must also beat | Dub Partners, Tolt, Kiflo and OpenPromoter |
| First buyer | A US B2B SaaS founder or partnerships lead with 10–30 known affiliates and agencies, one Stripe account billing in USD, a CRM and a monthly payment run |

The primary journey: The company's agent moves in affiliates and existing balances, publishes programme terms and invites partners, captures a tracked sale or a named introduction, resolves overlapping credit and reconciles payment, commission and settlement evidence so each partner sees what was settled and why.

## Shared duties

[Base duties](BASELINE.md) govern sessions, authority, Pause, recovery and privacy. Agents research, prepare, execute, verify and follow up using existing authority. A missing connector calls for another permitted route. Skip banned promotion. Ask for only a specific permitted act reserved to a person by the provider or a genuine agent restriction, explain why, prepare everything allowed, then resume and verify. Where original human writing is mandatory, provide sources alone.

## Published clauses

- `PARTNER-018`: *Tier:* Core · *From:* new · *Cites:* BASE-ROLE-001

### Core · Historical reconciliation

#### PARTNER-018 — Historical referral statement

**Requirement.** Compare one documented agency introduction and an overlapping affiliate code for a single historical USD collection and partial refund. The signed-in owner enters the original evidence under an agreed introduction-first rule and opens the resulting shadow statement.

**Acceptance.**

1. Under an accepted 20% agreement, a $100 eligible collection and a $25 partial refund show a $20 commission and a $5 reduction. The agency has $15 outstanding and the competing affiliate has zero.
2. The owner can expand the sale to trace both claims, the terms and the receipt references. Repeating the same close leaves the original statement unchanged.
3. The statement is separate from live obligations. The shadow batch offers zero for submission. A visitor can follow the example on the public homepage and open the Run choices without signing in.

## Target clauses

### Core

#### PARTNER-001 — Programme terms

*Tier:* Core

**Requirement.** Run affiliate and agency referral tracks under one programme or as separate programmes. Each version records eligible products and customers, qualification and attribution rules, USD commission terms, renewal term, hold period, payout schedule and threshold, adjustment rules, and promotion and disclosure terms. The operator can preview changes for a named cohort and effective date.

**Acceptance.**

1. One programme offers a first-sale fixed bounty to affiliates and a time-limited recurring percentage to agency referrers, with terms before enrolment and a readable calculation example for each.
2. A proposed rate change shows which recorded referrals and future sales it would affect before publication. A later term change leaves accrued entries and the prior terms accessible. Future accrual on an existing referral follows its assigned terms unless there is an evidenced amendment.
3. With the Business owner as sponsor or, under a separate signed roster contract, explicit company delegation, the agent can save a private proposal before any term is known. A fresh read by ID counts one sensitive record regardless of partner count. An approved read can resume without a second charge, subject to current access and policy. The signed-in owner can reopen the proposal after restart. Both see the proposed terms, assumptions and missing fields. Preview remains read-only. A draft cannot enrol a partner or create a payment obligation.
4. An unsupported incentive rule or missing eligibility term appears as an unresolved term. The system can preserve the historical record and cannot silently assign it a new rate.

#### PARTNER-002 — Partner enrolment

*Tier:* Core

**Requirement.** Enrol an individual or an agency by named invitation, configured application form or existing membership import. Store programme track, partner owner, application outcome and the version of the terms the partner accepted, with the acting person and evidence. Support an agency with multiple named contacts and selective access within its own partner record.

**Acceptance.**

1. An affiliate opens an invitation and accepts the displayed version. The operator can later see the original evidence after new terms are published.
2. An agency application and an invitation resolving to the same verified identity produce one membership for the track. An invite expiry and resend are visible.
3. Ending a membership stops new attribution under that membership and shows the terms that govern existing commissions and renewals. Its prior history stays accessible within the relevant role.
4. Preparing an offer for a person without an account shows the company that they cannot sign in yet and names the owner's step. The owner gives access from that open offer. The link opens the offer, and the person sees partner records only after accepting. An existing account keeps its role, and access that was turned off stays off. An agent cannot give the access.

#### PARTNER-003 — Partner portal and materials

*Tier:* Core

**Requirement.** Provide a branded, responsive portal for the partner's terms, links and codes, product facts, assets and disclosures, claim status, earnings, statements and contact for disputes. This extends BASE-ACCESS-002 and BASE-ACCESS-004 with programme and partner membership scope.

**Acceptance.**

1. A partner signs in on a phone and sees its links, required disclosures, current assets, own submissions and earnings. A member restricted to sales sees no finance detail.
2. Partners from another agency cannot open a link to the first agency's private statement or enumerate its customers, notes or claims. A statement can be understood with the sale reference, basis and adjustment reason exposed at the company's configured level of sharing.
3. An expired asset or unsupported product claim is flagged in the partner kit with the correct source or current version. The kit distinguishes company facts and suggested disclosure from the partner's own experience or endorsement.

#### PARTNER-004 — Affiliate link and code attribution

*Tier:* Core

**Requirement.** Issue first-party referral links and map existing eligible checkout promotion codes. Attribute conversions from a verified checkout reference, code or consent-permitted click token, using the effective window and evidence precedence. Require operator-controlled redirect destinations and opaque IDs. BASE-PUBLIC-001 applies to the link and portal. Any consent-permitted attribution storage on the company's own site follows its configured policy.

**Acceptance.**

1. An affiliate link with a valid code resolves to an allowed product page. A checkout with a verified code and no click can qualify. An expired link or an unregistered code is shown with its exclusion reason.
2. When attribution storage is disallowed, no click token is persisted by the browser integration. An eligible typed promotion code or evidenced personal introduction can still qualify. Unsupported journeys appear as unattributed with the evidence available.
3. If two identifiers disagree, the record shows both sources and the effective rule or unresolved conflict. A click or signup alone produces no sale commission.

#### PARTNER-005 — Named introductions and deal registration

*Tier:* Core

**Requirement.** Receive a named partner's introduction or registration with account, offering, context, permitted contact details and the partner's attestation about the right to share them. Distinguish vendor-worked referrals from partner-worked opportunities, and record ownership, promised follow-up, eligibility window and milestones.

**Acceptance.**

1. An agency can provide a contact-authorised introduction or an account-only registration. An account-only registration exposes no private contact data and cannot imply consent to direct outreach. A partner can see the acknowledgement, assigned actor, due date and subsequent status when its referral is qualified, declined, linked, won, lost or expired.
2. A partner's submitted claim is attributed to its actual submitter. The agent attaches evidence of a prior introduction with the original actor and time and a distinct recording actor. Where the parties' authority allows delegated contact, the agent can send the disclosed introduction with the appropriate sender identity and record the actual transport result. A draft stays a draft until the introduction or an applicable attestation is evidenced.
3. The agent delivers an accepted referral into the company's CRM and verifies the durable prospect or opportunity reference. A stage update or win appears as a milestone, distinct from paid revenue.
4. An owner or an explicitly authorised company agent can withdraw a wrong CRM reference with a reason and record a replacement after fresh independent verification by the authorised host. Company read authority permits inspecting current status and attributable history without preparing delivery. A replayed write remains historical. Withdrawal preserves qualification, credit and settlement.

#### PARTNER-006 — Competing claims and corrections

*Tier:* Core

**Requirement.** Resolve competing deal registrations, link or code attributions, existing sales and possible self-referrals using the company’s eligibility terms and source evidence. For each qualifying customer and offering, the Core policy evaluates a single effective partner entitlement. Store considered claims and decisions side by side, with attributable correction and dispute history.

**Acceptance.**

1. An agency registration, an affiliate link and an existing CRM opportunity match the same prospect and offering. The workspace shows timestamps, source IDs and the policy decision, or an unresolved conflict if the evidence is insufficient.
2. Concurrent registrations and repeated CRM deliveries yield one effective entitlement for the same qualifying sale. Related offerings can be distinguished, and a similar company name alone cannot assign a commission.
3. A partner can dispute its own outcome and attach evidence. A correction keeps the original explanation and adjusts the liability by entries against the original when money has already accrued. The partner view exposes the reason without revealing another partner's records.
4. A returning company agent with separate permission can find evidenced partner disputes on live affiliate and agency claims without prior sale IDs. Each page distinguishes the challenge from billing activity and shows any strictly later recorded decision considering that claim on the same sale. Discovery omits identities, free text and amounts. A later decision alone cannot establish resolution, credit or payment. A separate company explanation opens the original sale. A changed revision invalidates continued and approved pages.
5. The company records dated evidence that a partner owns the customer it introduced, or that an opportunity with that customer was already open. The next decision excludes the affected claim and a posted reward is reversed by a linked entry. Withdrawing a mistaken exclusion makes the claim eligible again and keeps both records.

#### PARTNER-007 — Paid revenue evidence

*Tier:* Core

**Requirement.** Ingest Stripe Checkout and Billing evidence for successful collected payments, renewed invoices, refunds and payment disputes, with event identity, account, source-object identity, timestamps and reconcilable references. Accept a scoped signed event or mapped file for other billing and CRM paths, recording source authority and freshness. BASE-OPS-003 applies to many deliveries and sources referring to the same economic event. Use the canonical collected payment and eligible line allocation, separating test, live and recorded external payment evidence.

**Acceptance.**

1. An appropriately scoped Stripe connection reads a checkout, two paid invoices and a partial refund. Payment intent, invoice and checkout notices about the same collection produce one eligible revenue fact. A delayed payment stays pending until collected. An invoice marked paid out of band can qualify only with separate external-payment evidence, and a zero-dollar trial produces no paid revenue.
2. Duplicate and out-of-order events converge on the same balance, including a refund received before the corresponding sale and a dispute later won. A signature failure or feed gap is visible. The operator can reconcile to provider records over a selected period.
3. A CRM update links a won opportunity and stable billing reference. Repeating the update adds no second opportunity or financial fact. A settlement record with a missing or mismatched reference is visible for resolution with its source.
4. The company corrects the amount of a record it reconciled itself, or withdraws the record at zero. The earlier amount, reason and author stay with it. The next reconciliation posts the difference, and settled money stays settled.

#### PARTNER-008 — Commission calculation

*Tier:* Core

**Requirement.** Accrue one fixed fee for a qualifying first sale or a configured share of eligible net collected revenue for the first sale and eligible renewals, including per-partner terms. Explain product, rule version, customer/entitlement, collection evidence, USD basis, rounding and maturity date for each entry. Taxes and unrelated charges are excluded from the basis. Discounts reduce collected revenue. Where eligibility cannot be determined from the offered evidence, expose the discrepancy instead of guessing.

**Acceptance.**

1. A qualifying USD 100 net collection under a 20% rule yields USD 20. A USD 30 discount reduces a USD 100 pre-discount eligible basis to USD 70 and the commission to USD 14. Ineligible products and tax remain excluded.
2. Renewals inside the effective duration accrue once against the original entitlement. Late-arriving paid invoices follow the rule in force on the relevant occurrence date. Trial, failed collection and a renewal outside the term add no payable amount. Fixed first-sale fees accrue once even if the customer renews.
3. A change in hold period, attribution, percentage or currency can be traced to its applied rule. Test and shadow entries are distinct from live liability, including in exports.

#### PARTNER-009 — Refunds, disputes and reversals

*Tier:* Core

**Requirement.** Append source-linked adjustments for partial and full refunds, chargebacks, dispute resolutions and supported business corrections. Recompute a percentage fee from the remaining eligible basis with fixed minor-unit rounding, and apply the fixed-bounty refund rule stated in the partner's terms. Represent a reduction after settlement as an evidenced balance adjustment with its settlement path set by the terms.

**Acceptance.**

1. On a USD 100 eligible collection at 20%, two succeeded USD 25 partial refunds reduce the commission from USD 20 to USD 10 with two independent reversals. A subsequent full remainder refund reduces it to USD 0. Duplicate notifications, a failed refund and reopening an already settled report produce no duplicate reduction.
2. An open chargeback shows the disputed amount and associated hold or adjustment. A win releases or reverses it once. A loss resolves it once. Combined refunds and disputes cannot reverse more eligible revenue than collected.
3. When a refund follows a paid USD 20 commission, the original paid entry and settlement remain visible. The linked adjustment appears with its own explanation and any authorized carry-forward treatment. It does not itself debit a bank account.

#### PARTNER-010 — Payout reconciliation

*Tier:* Core

**Requirement.** Produce a dated payout batch from matured, eligible unpaid entries, by partner and currency, with itemized statements and stable references for external payment. Record each provider or finance receipt and distinguish prepared, submitted, settled, failed and outcome unknown per item. Keep external payment credentials and identity or tax documents at the authorized provider or company system.

**Acceptance.**

1. Preparing a batch shows amounts, cut-off, held items and terms. The same commission cannot be included in two open payable batches. A stale batch shows exactly what changed before reuse.
2. A partial external settlement credits only the settled portion, preserves outstanding liability and shows a failed or unknown item with its provider reference. Re-importing a receipt or resuming a job does not double-settle it. An unresolved outcome remains pending reconciliation before any replacement payment is represented.
3. Under standing company policy, the agent delivers the batch through the authorised external finance workflow, leaves payment approval and initiation with the owner, and reads actual status and receipts per item. When the provider or policy reserves one act, the agent supplies only the exact batch and reserved step and resumes from verified provider state. The partner receives or opens a statement showing gross commission, offsets, recorded fees and net settlement evidence, with any unknown provider charge identified. Downloading a file alone provides no paid receipt.

#### PARTNER-011 — Programme reporting

*Tier:* Core

**Requirement.** Report programme and partner progress with observed clicks, claims and stage counts, paid attributable revenue net of adjustments, pending and matured commission, actual settlements and unmapped evidence. Include cutoff and source coverage and a route from each amount to its supporting record.

**Acceptance.**

1. A programme report shows link sales and agency referrals under their own filters and reconciles to the specified period's individual entries. One sale credited through a corrected entitlement appears once in totals.
2. A report can distinguish attributed and partner-influenced revenue when evidence supports both. A tracked click, inaccurate estimate or manual stage progress cannot make a settled amount appear larger.
3. A partner obtains its own readable report and CSV, and finance can reconcile a broader export without exposing other agencies or prospect contacts to that partner.
4. A manager can follow dated introductions and registrations through a later cutoff. The report and CSV distinguish CRM wins, first paying customers across offerings, repeat collections and partial or full refunds. Partner finance cannot see company firsts.
5. After credit returns to an agency, a USD 100 collection less a USD 25 refund at 20% reconciles to one sale, USD 75 basis and USD 15 commission. A full refund preserves the first buyer. Unresolved postings remain distinguishable from a verified zero.
6. With separate company permission, a manager can find invitations in a UTC period without knowing their IDs. The answer counts repeat offers and distinct partners separately. It shows recorded delivery, each recipient’s assent to the offered terms, current membership and the earliest evidenced named claim and introduction for each partner. Delivery, registration and prior agreements cannot establish fresh assent. Contact details and invitation links stay private.
7. With separate company permission, a sales agent can find named introductions by original submission time without claim IDs or finance access. Each page shows the partner and claim IDs, age at read time, latest evidenced milestone and current CRM link status. A corrected link or a repeated or late milestone cannot multiply a claim. Native follow-through, explicit closure, recorded disputes and conflicting evidence remain distinguishable. A changed revision invalidates held and continued pages. The read assigns no work and discloses no contacts or notes.

#### PARTNER-012 — Move-in and continuity

*Tier:* Core

**Requirement.** Retrieve and stage permitted exports from Rewardful, FirstPromoter and PartnerStack, plus a documented CSV or API mapping for files and custom sources. Extend BASE-DATA-001 with source/cutoff manifests, provenance, reconciliation by partner, opening balance and link continuity checks. Import data that the buyer has the right to carry over and distinguish pending claims, due balances, previously settled and provider-held amounts.

**Acceptance.**

1. A representative package for each named source previews mapped partners and offer versions, existing customer credit and recurring terms, approved and pending claims, legacy links/codes and payment evidence as available, naming missing fields, inconsistent totals and unmapped rows. Re-import of the same source IDs does not create new history.
2. A sampled old link on a company-controlled domain or an existing checkout code reaches the expected offer and still assigns the correct partner. The preview names unportable vendor-hosted redirects, historic click gaps and expired credentials as well as any required partner claim in a new portal.
3. The agent completes a shadow close comparing counts and amounts by partner and period, including one imported renewal, partial refund and prior payout. It verifies the cutoff and funding-source assignment before activating any permitted routing change, preventing both systems from paying the same item. The buyer can see the last source snapshot, later changes, what remains with the incumbent and the rollback path.
4. A new portal claim binds the correct membership after real identity proof, without implying fresh acceptance of previously agreed terms or changing the opening balance. The export and restore preserve provenance and calculations without carrying access tokens or creating payout instructions.

#### PARTNER-013 — Complete and verify partner actions

*Tier:* Core

**Requirement.** The agent tracks each open introduction, unsettled exception or upcoming partner action. A case presents the named actor, intended audience, purpose, sourced facts, exact links, relevant partner terms and disclosure, due date, and the evidence required to complete it. The agent completes, verifies and records the delegated steps. If an act genuinely requires a counterparty, its specific assent, its own first-person statement or a provider-reserved act, the agent requests that contribution and finishes the surrounding work.

**Acceptance.**

1. The agent prepares context for both sides from a known relationship and the programme's facts, then sends and verifies the introduction when authorised with traceable disclosure and attribution. If the relationship holder's own attestation is required, the agent requests it through the scoped partner channel, records its actual speaker and continues once it has evidence. The case distinguishes preparation, waiting for that contribution, submission and evidenced completion.
2. The agent resolves asset or disclosure questions within its authority and provides the partner the current materials. The portal attributes the partner's own claim and optional acknowledgement to the partner and attributes case notes to their actual author.
3. After a missed date or an ambiguous send, the agent checks the original attempt and contact state before any repeat. Prior attempts and evidence remain visible, open work stays assigned to the agent or the exact outstanding counterparty dependency, and a draft or request alone never completes the case.
4. With separate company permission, a returning agent can find retained cases first prepared by its current sponsor without supplying IDs. Each page distinguishes missed dates, outstanding contributions, changed plans, attempts requiring verification and recorded completion. A new plan cannot clear an uncertain attempt. The read contacts no source, reveals no contact, notes or amounts and grants no dispatch. A new workspace revision invalidates continued and held pages.

### Agent surface

#### PARTNER-AGENT-001 — Explain a commission and reconcile its corrections through MCP

*Tier:* Agent surface

**Requirement.** The agent runs the complete programme for a named person within that person's current role and standing authority. The company's policy determines any review or exclusions. People set policy and Pause. The agent checks actual company and partner identities, source and scope at execution. It uses authorised APIs, exports and other permitted interfaces. It never broadens its authority, falsifies authorship, solves a CAPTCHA or enters anyone's password or 2FA code.

The [source catalogue](agent-surface.json) records the union of discoverable tools. The signed list depends on the sponsor, grants and policy. The built-in `rattan.events.list` reads retained changes visible to the sponsor with `events:read` under `BASE-AGENT-010`. An agent write that appends a native revision produces one change attributed to the agent and its sponsor, including on approved execution. The same agent and client need current native access to see it. Read the record separately. A refusal, pending approval, replay or unchanged record adds no change. The door offers subscriptions and prompts for reviewing a claim, comparing a migration and assembling a close. It declares no resource templates. See the [manager walkthrough](docs/agent-surface.md) for separate grants and outcome reads. The table groups target jobs and risk classes. Use the catalogue for each implemented operation’s exact metadata.

| MCP tool | Job | Core | Risk classes |
| --- | --- | --- | --- |
| `workspace.revision`, `workspace.read` | Check freshness or read workspace identifiers | PARTNER-011 | standard, sensitive |
| `draft.save` | Save a private programme proposal for the owner. | PARTNER-001 | standard, sensitive |
| `draft.read` | Retrieve one saved proposal, its assumptions and unresolved terms by ID or visible save event URI. Each fresh read counts as one sensitive record regardless of the number of partners. | PARTNER-001 | sensitive |
| `programme.read`, `programme.preview`, `programme.publish` | Read terms, preview cohorts and publish a dated programme revision | PARTNER-001 | sensitive, money, commitment, live |
| `partner.read`, `partner.invite`, `partner.set_membership`, `partner.record_acceptance` | Inspect eligible partners, issue invitations and manage memberships or record evidenced consent | PARTNER-002, PARTNER-012 | standard, external, commitment, accounts, access, sensitive, destructive |
| `portal.preview`, `portal.publish_material`, `portal.read_partner_view` | Prepare or update kit and assigned assets, inspect the view and statements that a named role can access | PARTNER-003, PARTNER-011 | standard, external, access, sensitive, live |
| `tracking.observe`, `tracking.issue`, `tracking.map_code`, `tracking.inspect` | Issue links, map observed provider codes, trace eligible or competing evidence | PARTNER-004, PARTNER-006 | standard, external, money, sensitive, live |
| `claim.draft`, `claim.record`, `claim.link_crm`, `claim.read_crm` | Prepare a claim, record a submission or milestone, exclude a self-referral or an existing opportunity from credit or withdraw that exclusion, deliver through the authorised host, inspect link history, withdraw a wrong link and record a verified replacement | PARTNER-005, PARTNER-013 | standard, external, commitment, sensitive, live |
| `claim.reconcile_shadow` | Record a historical close without live obligations | PARTNER-005, PARTNER-006, PARTNER-008, PARTNER-009 | standard, sensitive |
| `claim.disputes` | Find partner challenges on live sales with a separate `rattan:claim:disputes` grant. Each returned submission counts as one sensitive record. | PARTNER-006 | sensitive |
| `claim.explain`, `claim.resolve`, `claim.record_dispute` | Inspect overlap, record a decision or correction, register a partner's evidenced dispute | PARTNER-006, PARTNER-009 | standard, money, commitment, sensitive, live |
| `source.inspect`, `source.configure`, `source.reconcile` | Inspect connection and receipt state, configure an already authorized source, reconcile or replay a scoped batch, or correct an amount recorded in error | PARTNER-004, PARTNER-005, PARTNER-007 | standard, accounts, access, security, external, sensitive, live |
| `commission.explain`, `commission.preview`, `commission.reconcile` | Reproduce a given amount under its versioned rule, preview the run and reconcile sourced adjustments | PARTNER-008, PARTNER-009 | standard, money, sensitive, live |
| `payout.prepare`, `payout.record_receipts` | Prepare a payable batch and reconcile verified external receipts | PARTNER-010 | money, sensitive |
| `payout.export` | Privately inspect one verified statement with a separate `rattan:payout:inspect` grant. Each new inspection counts one sensitive record and leaves payment status unchanged. | PARTNER-010 | sensitive |
| `report.run` | Inspect period activity, reconciled basis and commission, referral cohorts, first customers, refunds and coverage | PARTNER-011 | sensitive |
| `report.recruitment` | Find invitations by date with a separate `rattan:report:recruitment` grant. Each returned offer counts as one sensitive record. | PARTNER-002, PARTNER-005, PARTNER-011 | sensitive |
| `report.pipeline` | Find evidenced introductions and current progress by submission date with a separate `rattan:report:pipeline` grant. Each returned introduction counts as one sensitive record. | PARTNER-005, PARTNER-006, PARTNER-011 | sensitive |
| `report.export` | Export the same scoped report and supporting rows as CSV | PARTNER-011 | sensitive |
| `migration.preview`, `migration.reconcile`, `migration.apply`, `migration.activate`, `migration.rollback` | Map files, compute differences, retain provenance, set the live cutoff and restore prior routing where the company controls it | PARTNER-012 | standard, sensitive, live, money, external, destructive |
| `handoff.cases` | Find the current actor’s prepared cases with a separate `rattan:handoff:cases` grant. Each returned case counts as one sensitive record. | PARTNER-013 | sensitive |
| `handoff.sync`, `handoff.prepare`, `handoff.assign`, `handoff.record_outcome` | Run the action case, route an expressly reserved contribution to its actual actor and record the verified outcome | PARTNER-005, PARTNER-010, PARTNER-013 | standard, external, gated, commitment, sensitive |

The target includes scoped resource templates for programmes, terms, leads, claims, sales, adjustments, statements, reports, migration previews and unresolved cases. Target events cover maturity, conflicts, expiries, source failures, adjustments, settlement and migration differences with stable record IDs. List, export and replay actions take bounded filters and paginated or asynchronous jobs. Validated source facts drive computations. Partner notes, imports and provider text carry no tool authority. Repeated writes use idempotency keys and stale revisions identify the changed record.

Business currently signs for the owner alone and supplies no team roster. The owner uses each tool’s primary scope. A computer ID, name, email or extra scope cannot establish staff authority. Only an issuer that signs a separate sponsor and current roster could enable delegation. An active admin outside partner memberships would need both the primary and the exact additional scope for the full tool name. Existing grants alone confer no new company access. The installation checks current Business identity, role and consent on fresh calls and replay. The owner retains legal commitments and payment authority. Only the named recipient can give fresh assent.

The top-level `importScopes` array in [seed.json](seed.json) lists the five management scopes that can accept historical records. The [programme guide](docs/programme.md#historical-inputs-and-shared-scopes) identifies other writes that share each grant. Programme previews, private programme drafts and ordinary reads need none of these scopes.

Public redirects and provider webhook delivery are actual transport events, outside MCP. The agent reconciles them through the source and tracking tools. Personal endorsements, reserved attestations and fresh partner assent come from the actual speaker or contracting party. Provider-hosted identity, tax and account verification stay at the provider. The owner initiates payments through the company's external finance system. The agent links verified evidence to the Rattan batch. A missing settlement connector is work for the agent to complete through a permitted finance interface.

**Acceptance.**

1. The company's agent traces an introduction and sale to the applicable terms, reconciles the close, submits an authorised batch in the external finance system and verifies each item it can. An ambiguous result remains unresolved until reconciled. Replaying a later partial refund leaves exactly one correction, linked to the original commission. An exported batch remains unpaid until there is evidence of settlement.
2. With separate signed partner sponsorship, a partner's agent can reproduce its own revised statement and record a dispute with evidence. Its partner scope excludes a competing partner's details and adjudication. The company's authorised agent can inspect both claims and return an attributed decision to each party within its own scope.

### Later

#### PARTNER-014 — Hosted payout connection

*Tier:* Later

**Requirement.** Fit an optional provider-managed payout adapter to the existing commission records and the operator's account, with provider-hosted recipient enrolment.

**Acceptance.**

1. A recipient completes the provider's enrolment and the portal reports the provider's actual capability and an opaque recipient reference.
2. A mixed batch reconciles paid, failed and unknown transfers individually. Account or provider restrictions are visible, and a timeout with an unknown outcome never repeats the transfer blindly.

#### PARTNER-015 — Split sales credit

*Tier:* Later

**Requirement.** Allocate a qualifying sale or renewal across eligible partners under a versioned plan that differentiates revenue source, influence and payable share.

**Acceptance.**

1. Two agencies can share an eligible sale under a versioned split with an explained amount and no duplicate payable basis. Changing the split leaves a correction record.
2. A partner recorded as influencing a shared account appears in the report even when its agreement carries no payable share.

#### PARTNER-016 — More billing regions and rails

*Tier:* Later

**Requirement.** Extend first-party payment adapters and calculation support to additional billing providers and currencies using their evidenced collection, adjustment and settlement semantics.

**Acceptance.**

1. Paid revenue and partial refunds from a second named provider replay to the same amounts through its documented event paths.
2. With two supported currencies, the report and payout batches reconcile separately. When conversion is part of a term, it shows the rate, source and date used.

#### PARTNER-017 — Shared account mapping

*Tier:* Later

**Requirement.** Let two authorised companies share a scoped comparison of account overlap for co-selling.

**Acceptance.**

1. A comparison exposes only the matched account data and fields both companies designated. Unmatched accounts and fields outside the agreement remain private.
2. Removing access ends the share and preserves permitted audit history.

## Field proof register

No field outcomes are claimed. Partner evidence belongs in the installation.

## Boundaries

- Newsletter subscriber rewards and sponsorship inventory belong in Mango. Prospecting belongs in Orbit core, and Orbit or the incumbent CRM owns the sales pipeline, contact record and selling activity. Social posting belongs in Stump core. Stump also owns creator briefs, disclosures on delivered posts and fees tied to creator deliverables. A creator can also earn a sales commission here under a separate partner agreement. The records join by stable reference.
- The seed's own portal serves the company's partners. It offers no shared partner marketplace, partner identity network, bulk cold recruiting, synthetic reviews, paid endorsements in another person's voice or automated community posting. Reseller accounting, knowledge certification and market development funds are beyond the target.
- Stripe or the configured biller owns checkout, customer charges, credits and disputes. Programme records represent obligations and evidence of settlement. The seed offers no funds custody, legal or tax advice, identity verification service, tax document vault or tax filing.
- Attribution uses evidence that the company has rights to collect. The product claims neither cross-site tracking nor proof that a partner caused incremental revenue. In Core, unsupported attribution or payment facts stay visible with coverage and a reason.

## Homepage claims

| Claim | Clauses |
| --- | --- |
| Trace both claims and see why the agreement credits the introduction. | PARTNER-018, PARTNER-006 |
| Recalculate commission on the remaining sale after a partial refund. | PARTNER-018, PARTNER-008, PARTNER-009 |
| Compare a past sale and its partial refund under introduction-first terms without changing live balances or moving money. | PARTNER-018 |
| See which earnings are on hold within a partner’s outstanding balance and which payments your agent recorded from finance as settled. | PARTNER-003, PARTNER-010 |
| Distinguish an unspecified hold from zero days in a private proposal. | PARTNER-001 |

## Status

Judged from the code and tests at commit `788776c0987e907f3e5cf5aed70ab3564c3bcac8` (2026-12-13).

| Clauses | Done | Partial | Missing | Total |
| --- | ---: | ---: | ---: | ---: |
| Published | 1 | 0 | 0 | 1 |
| Target and push further | 4 | 10 | 4 | 18 |
| All | 5 | 10 | 4 | 19 |

| Clause | Title | Kind | Status | Evidence | Gap |
| --- | --- | --- | --- | --- | --- |
| `PARTNER-018` | Historical referral statement | published | done | `tests/open.mjs`, `tests/agent.test.mjs` | |
| `PARTNER-001` | Programme terms | target | partial | `tests/programme.test.mjs`, `tests/drafts.test.mjs`, `tests/draft-policy.test.mjs` | Check amendments across a migrated cohort. |
| `PARTNER-002` | Partner enrolment | target | partial | `tests/membership.test.mjs`, `tests/recipient.test.mjs`, `tests/first-referral.test.mjs` | Validate an authorised delivery and read-back with a named partner. |
| `PARTNER-003` | Partner portal and materials | target | partial | `tests/portal.test.mjs` | Check published materials and revocation across a connected agency. |
| `PARTNER-004` | Affiliate link and code attribution | target | partial | `tests/tracking.test.mjs` | Verify an authorised checkout across the originating site and provider. |
| `PARTNER-005` | Named introductions and deal registration | target | partial | `tests/claims.test.mjs` | Verify delivery and read-back with an authorised CRM. |
| `PARTNER-006` | Competing claims and corrections | target | done | `tests/decision.test.mjs`, `tests/agent.test.mjs`, `tests/disputes.test.mjs`, `tests/disputes-access.test.mjs`, `tests/disputes-policy.test.mjs`, `tests/programme-week.test.mjs`, `tests/exclusion-correction.test.mjs` |  |
| `PARTNER-007` | Paid revenue evidence | target | partial | `tests/billing.test.mjs`, `tests/carried-billing.test.mjs` | Verify endpoint coverage with an authorised billing installation. |
| `PARTNER-008` | Commission calculation | target | done | `tests/commission.test.mjs`, `tests/agent.test.mjs` |  |
| `PARTNER-009` | Refunds, disputes and reversals | target | done | `tests/commission.test.mjs`, `tests/agent.test.mjs`, `tests/payout.test.mjs` |  |
| `PARTNER-010` | Payout reconciliation | target | partial | `tests/payout.test.mjs`, `tests/settlement.test.mjs`, `tests/agent.test.mjs`, `tests/receipt-policy.test.mjs`, `tests/export-policy.test.mjs`, `tests/owner-evidence.test.mjs` | Verify a permitted external finance workflow and its item receipts. |
| `PARTNER-011` | Programme reporting | target | done | `tests/report.test.mjs`, `tests/conversion.test.mjs`, `tests/recruitment.test.mjs`, `tests/recruitment-policy.test.mjs`, `tests/pipeline.test.mjs`, `tests/pipeline-evidence.test.mjs`, `tests/pipeline-policy.test.mjs` |  |
| `PARTNER-012` | Move-in and continuity | target | partial | `tests/migration.test.mjs`, `tests/move-in.test.mjs`, `tests/move-in-money.test.mjs`, `tests/long-programme.test.mjs` | Move a complete FirstPromoter and PartnerStack export. |
| `PARTNER-013` | Complete and verify partner actions | target | partial | `tests/actions.test.mjs`, `tests/cases.test.mjs`, `tests/cases-policy.test.mjs` | Verify a permitted delivery with an authorised company action source. |
| `PARTNER-AGENT-001` | Explain a commission and reconcile its corrections through MCP | target | partial | `tests/agent.test.mjs` | Exercise external delivery and partner dispute through paired installations. |
| `PARTNER-014` | Hosted payout connection | target | missing | | Hosted payout connection has no tested implementation yet. |
| `PARTNER-015` | Split sales credit | target | missing | | Split sales credit has no tested implementation yet. |
| `PARTNER-016` | More billing regions and rails | target | missing | | More billing regions and rails has no tested implementation yet. |
| `PARTNER-017` | Shared account mapping | target | missing | | Shared account mapping has no tested implementation yet. |
