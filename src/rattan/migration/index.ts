/**
 * PARTNER-012 commands take flat JSON inputs. Example preview for a terms-only
 * Rewardful export (with the source's documented term values):
 *
 *   { migrationId: "move-1", source: "rewardful", sourceAccount: "account-1",
 *     snapshotId: "export-1", cutoff: "2026-05-31T23:59:59Z", currency: "USD", environment: "live",
 *     snapshotEvidence: "archive/manifest-1", authorityEvidence: "case/carry-rights",
 *     rows: { terms: [{ campaign_version_id: "campaign-v1", id: "terms-1",
 *       evidence: "archive/row-1", programme: "main", track: "affiliate",
 *       offering: "product", effectiveAt: "2026-01-01T00:00:00Z", windowDays: 30,
 *       holdDays: 30, renewalDays: 365, rateBps: 2000, bounty: 0, minimum: 0,
 *       disclosure: "Affiliate disclosure v1", precedence: "code", bountyRefund: "full" }] } }
 *
 * Tables are terms, partners, claims, facts, entries, settlements, routes.
 * Provide JSON objects or a headered CSV string per table. These are prepared
 * export profiles. See rows.ts for the vendor-specific sourceId columns. Named
 * profiles use canonical field names for other columns. Override columns with
 * mapping: { partners: { sourceId: "Affiliate Number", name: "Affiliate Name" } }.
 * Custom sources explicitly map every supplied field. Omit unavailable optional
 * fields and use gaps: [{ kind: "historic-click-gap", evidence: "archive/coverage" }]
 * for coverage limitations. Other gap kinds are expired-credentials and
 * incumbent-held. Keep the original permitted export and evidence at source.
 * Supply opaque evidence references without secrets or access tokens.
 *
 * Each sourceId is stable within its table and source account. Each id and
 * foreign key is the canonical ID from the evidenced crosswalk. Claim actor
 * and acceptance evidence describe historical events. Partner contacts start
 * empty pending the portal's identity proof. Facts support collected sales,
 * first-sale-linked renewals and refunds with explicit sourceMode "live".
 * Entries carry historical commission or
 * opening amounts. Settlements are receipt allocations with stable canonical IDs,
 * one per entry and receipt allocation, with only settled amounts credited.
 *
 * reconcile takes migrationId, reconciliationId, closeEvidence, periods, balances,
 * and routeChecks. Use the preview's metric names and provide independent close
 * totals for each observed UTC month and each partner's as-of-cutoff balances.
 * Sales count first sales. Renewals, refunds and settled allocations are counted
 * separately. Due is net of settlements and signed adjustments. For every
 * transferred route supply routeId, checkedAt, ownerEvidence, testEvidence,
 * observedKey, observedPartnerId, observedOffering, observedTarget, previousPartnerRef,
 * previousTarget and previousEvidence. Retained routes stay with the incumbent.
 * Links accept HTTPS and documented referral-code query keys (see rows.ts).
 * Targets are stable HTTPS offer URLs without query, fragment or credentials.
 *
 * apply takes migrationId and reconciliationId. activate also takes cutoff,
 * observedAt, cutoffEvidence, futureFundingEvidence and funding. Supply one
 * funding row per partner with partnerId, dueCents, owner (incumbent or rattan)
 * and evidence. A positive Rattan assignment requires incumbentExclusionEvidence.
 * With carry (see carry.ts) the applied rows also become the live programme.
 * Without it pending amounts remain with the incumbent. Only new events
 * strictly after cutoff belong to the new routing plan. rollback takes
 * migrationId, rollbackCutoff, rollbackEvidence and fundingEvidence for the
 * exclusive funding of the intervening period. Restore applies to new events
 * strictly after rollbackCutoff and retains historical funding and provenance.
 *
 * Applied rows live in book.extra.migration until a carried activation. After
 * that the live books hold them and the migration.apply revision keeps the export.
 * These commands record decisions. The host and agent own source and control
 * verification, identity proof, routing readback, and any authorized live work.
 */
import { isCompany } from '../access.ts'
import type { Book, Command, Commands, Context, Data } from '../model.ts'
import { carry, carryPlan, condense, leavePlan, rehearse, storageLimit, storedBytes } from './carry.ts'
import { compare, summarize, validate } from './close.ts'
import type { Close } from './close.ts'
import { byId, date, integer, list, object, oneOf, parseRows, routeKey, sources, string, tables, url } from './rows.ts'
import type { Issue, Route, Rows, Source } from './rows.ts'

interface Stamp { actor: string; at: string }
interface Snapshot {
  source: Source
  sourceAccount: string
  snapshotId: string
  cutoff: string
  currency: 'USD'
  environment: 'live'
  snapshotEvidence: string
  authorityEvidence: string
  gaps: { kind: string; evidence: string }[]
}
interface Reconciliation {
  id: string
  closeEvidence: string
  differences: ReturnType<typeof compare>
  continuity: ReturnType<typeof routeComparison>
  matched: boolean
}
interface Stage extends Data {
  type: 'snapshot'
  id: string
  manifest: Snapshot
  rows: Rows
  issues: Issue[]
  close: Close | null
  preview: Stamp
  reconciliations: (Reconciliation & { recorded: Stamp })[]
  applied?: Stamp & { reconciliationId: string }
  activation?: Stamp & { plan: ReturnType<typeof activationPlan> }
  carried?: ReturnType<typeof openLive>
  // Payments the billing feed had already recorded here, dated before the cutover.
  recordedBefore?: string[]
  rollback?: Stamp & { cutoff: string; evidence: string; fundingEvidence: string }
}

function stamp(ctx: Context): Stamp {
  if (!isCompany(ctx)) throw new Error('owner required without company delegation')
  return { actor: string(ctx.actor, 'authenticated actor'), at: date(ctx.now, 'current time') }
}
function stages(book: Book): Stage[] {
  return (book.extra.migration ?? []).filter(row => row.type === 'snapshot') as Stage[]
}
function get(book: Book, value: unknown): Stage {
  const id = string(value, 'migrationId')
  const stage = stages(book).find(row => row.id === id)
  if (!stage) throw new Error('unknown migrationId')
  return stage
}
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
function json<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
function inScope(a: Snapshot, b: Snapshot): boolean {
  return a.source === b.source && a.sourceAccount === b.sourceAccount
}
function previous(book: Book, manifest: Snapshot, ignore?: string): Stage | undefined {
  let latest: Stage | undefined
  for (const row of stages(book)) {
    if (row.id !== ignore && row.applied && inScope(row.manifest, manifest) &&
        (!latest || row.manifest.cutoff > latest.manifest.cutoff)) latest = row
  }
  return latest
}
function changeSummary(prior: Rows | undefined, current: Rows) {
  return tables.flatMap(table => {
    const old = new Map((prior?.[table] ?? []).map(row => [row.sourceId, row]))
    const seen = new Set(current[table].map(row => row.sourceId))
    const revised = current[table].flatMap(row => {
      const earlier = old.get(row.sourceId)
      if (same(earlier, row)) return []
      return [{ table, sourceId: row.sourceId, kind: earlier ? 'changed' : 'added' }]
    })
    const removed = [...old.keys()].filter(id => !seen.has(id))
      .map(sourceId => ({ table, sourceId, kind: 'removed' }))
    return [...revised, ...removed]
  })
}

function preview(book: Book, input: Data, ctx: Context) {
  const recorded = stamp(ctx)
  const id = string(input.migrationId, 'migrationId')
  const manifest: Snapshot = {
    source: oneOf(input.source, 'source', sources), sourceAccount: string(input.sourceAccount, 'sourceAccount'),
    snapshotId: string(input.snapshotId, 'snapshotId'), cutoff: date(input.cutoff, 'cutoff'),
    currency: oneOf(input.currency, 'currency', ['USD']),
    environment: oneOf(input.environment, 'environment', ['live']),
    snapshotEvidence: string(input.snapshotEvidence, 'snapshotEvidence'),
    authorityEvidence: string(input.authorityEvidence, 'authorityEvidence'),
    gaps: (input.gaps === undefined ? [] : list(input.gaps, 'gaps')).map(item => {
      const gap = object(item, 'gap')
      return {
        kind: oneOf(gap.kind, 'gap kind', ['historic-click-gap', 'expired-credentials', 'incumbent-held']),
        evidence: string(gap.evidence, 'gap evidence'),
      }
    }),
  }
  if (manifest.cutoff > recorded.at) throw new Error('cutoff is in the future')
  if (stages(book).some(row => row.carried && inScope(row.manifest, manifest))) {
    throw new Error('this account already went live here and cannot be moved in again, even after a rollback. While it is live, record later payments with source.reconcile')
  }
  const leave = leavePlan(input.leave)
  if (input.brief !== undefined && typeof input.brief !== 'boolean') throw new Error('brief must be true or false')
  const mapped = parseRows(input, manifest.source)
  const { rows } = mapped
  const issues = [...mapped.issues, ...validate(rows, manifest.cutoff)]
  if (!issues.length && tables.every(table => rows[table].length === 0)) throw new Error('no mapped migration rows')
  const close = issues.length ? null : summarize(rows)
  const existing = stages(book).find(row => row.id === id ||
    (inScope(row.manifest, manifest) && row.manifest.snapshotId === manifest.snapshotId))
  // Nothing was compared or applied yet, so a corrected preview replaces the draft.
  if (existing?.id === id && !existing.reconciliations.length && !existing.applied) {
    Object.assign(existing, { manifest, rows, issues: json(issues), close, preview: recorded })
  } else if (existing) {
    if (existing.id !== id || !same(existing.manifest, manifest) ||
        !same(existing.rows, rows) || !same(existing.issues, issues)) throw new Error('snapshot identity already used')
  } else {
    const stage: Stage = {
      type: 'snapshot', id, manifest, rows, issues: json(issues), close, preview: recorded, reconciliations: [],
    }
    const records = book.extra.migration ??= []
    records.push(stage)
  }
  const prior = previous(book, manifest, id)
  const routeContinuity = rows.routes.map(route => ({
    routeId: route.id, key: route.key, kind: route.kind, partnerId: route.partnerId, target: route.target,
    status: route.disposition === 'retain' ? 'retained' : 'verification-required', reason: route.reason,
  }))
  return json({
    migrationId: id, manifest, issues, previousMigrationId: prior?.id ?? null,
    // The caller already holds a large export. Its own rows would fill the reply.
    ...(!input.brief && { rows, close, routeContinuity, changes: changeSummary(prior?.rows, rows) }),
    counts: Object.fromEntries(tables.map(table => [table, rows[table].length])),
    droppedColumns: mapped.dropped,
    ...(close && { carry: rehearse(book, { id, rows, cutoff: manifest.cutoff, close }, leave, ctx) }),
    portalClaimsRequired: rows.partners.filter(row => !row.endedAt && !row.noContact).map(row => row.id),
  })
}

function routeComparison(stage: Stage, input: Data, at: string) {
  const routes = new Map(stage.rows.routes.filter(row => row.disposition === 'transfer').map(row => [row.id, row]))
  const terms = byId(stage.rows.terms)
  const seen = new Set<string>()
  const checks = list(input.routeChecks, 'routeChecks').map(item => {
    const check = object(item, 'route check')
    const routeId = string(check.routeId, 'routeId')
    const route = routes.get(routeId)
    if (!route || seen.has(routeId)) throw new Error('unknown or duplicate transferred route check')
    seen.add(routeId)
    const checkedAt = date(check.checkedAt, 'checkedAt')
    if (checkedAt < stage.manifest.cutoff || checkedAt > at) throw new Error('route check outside cutoff and current time')
    const observedKey = routeKey(check.observedKey, route.kind)
    const observedPartnerId = string(check.observedPartnerId, 'observedPartnerId')
    const observedOffering = string(check.observedOffering, 'observedOffering')
    const observedTarget = url(check.observedTarget, 'observedTarget')
    const offering = terms.get(route.termsId)!.offering
    return {
      routeId, checkedAt, observedKey, observedPartnerId, observedOffering, observedTarget,
      ownerEvidence: string(check.ownerEvidence, 'ownerEvidence'), testEvidence: string(check.testEvidence, 'testEvidence'),
      previousPartnerRef: string(check.previousPartnerRef, 'previousPartnerRef'),
      previousTarget: url(check.previousTarget, 'previousTarget'),
      previousEvidence: string(check.previousEvidence, 'previousEvidence'),
      matched: observedKey === route.key && observedPartnerId === route.partnerId &&
        observedOffering === offering && observedTarget === route.target,
    }
  }).sort((a, b) => a.routeId < b.routeId ? -1 : Number(a.routeId !== b.routeId))
  return { checks, unchecked: [...routes.keys()].filter(id => !seen.has(id)) }
}

function reconcile(book: Book, input: Data, ctx: Context) {
  const recorded = stamp(ctx)
  const stage = get(book, input.migrationId)
  if (!stage.close) throw new Error('resolve preview validation issues before reconciliation')
  const id = string(input.reconciliationId, 'reconciliationId')
  const closeEvidence = string(input.closeEvidence, 'closeEvidence')
  if (closeEvidence === stage.manifest.snapshotEvidence) throw new Error('independent close evidence required')
  const differences = compare(input, stage.close)
  const continuity = routeComparison(stage, input, recorded.at)
  const matched = differences.length === 0 && continuity.unchecked.length === 0 &&
    continuity.checks.every(check => check.matched)
  const result: Reconciliation = { id, closeEvidence, differences, continuity, matched }
  const existing = stage.reconciliations.find(row => row.id === id)
  if (existing) {
    const { recorded: _, ...old } = existing
    if (!same(old, result)) throw new Error('reconciliation identity already used')
  } else {
    if (stage.applied) throw new Error('snapshot already applied')
    stage.reconciliations.push({ ...result, recorded })
  }
  return json({ migrationId: stage.id, ...result, close: stage.close })
}

function reconciled(stage: Stage, value: unknown) {
  const id = string(value, 'reconciliationId')
  const latest = stage.reconciliations.at(-1)
  if (!latest?.matched || latest.id !== id || !stage.close) throw new Error('current matching reconciliation required')
  return { latest, close: stage.close }
}

function checkReplacement(prior: Rows, current: Rows) {
  for (const table of tables) {
    const ids = new Map(current[table].map(row => [row.id, row.sourceId]))
    const sourceIds = new Map(current[table].map(row => [row.sourceId, row.id]))
    for (const { id, sourceId } of prior[table]) {
      if ((ids.has(id) && ids.get(id) !== sourceId) || (sourceIds.has(sourceId) && sourceIds.get(sourceId) !== id)) {
        throw new Error(`source crosswalk changed for ${table} row ${sourceId}`)
      }
    }
  }
  const facts = byId(current.facts)
  const terms = byId(current.terms)
  const claims = byId(current.claims)
  const entries = byId(current.entries)
  const settlements = byId(current.settlements)
  for (const { evidence: _, ...row } of prior.facts) {
    const next = facts.get(row.id)
    const { evidence: _next, ...identity } = next ?? {}
    if (!same(identity, row)) throw new Error(`historical fact changed or disappeared: ${row.sourceId}`)
  }
  for (const { evidence: _, ...row } of prior.terms) {
    const next = terms.get(row.id)
    if (next) {
      const { evidence: _next, ...version } = next
      if (!same(version, row)) throw new Error(`terms version changed: ${row.sourceId}`)
    }
  }
  for (const { evidence: _, status, ...row } of prior.claims) {
    const next = claims.get(row.id)
    if (!next && status === 'pending') continue
    const { evidence: _next, status: nextStatus, ...identity } = next ?? {}
    if (!same(identity, row) || (status === 'approved' && nextStatus !== status)) {
      throw new Error(`historical claim changed or disappeared: ${row.sourceId}`)
    }
  }
  for (const { evidence: _, status: _status, ...row } of prior.entries) {
    const next = entries.get(row.id)
    const { evidence: _next, status: _nextStatus, ...event } = next ?? {}
    if (!same(event, row)) throw new Error(`historical commission changed or disappeared: ${row.sourceId}`)
  }
  for (const { evidence: _, ...row } of prior.settlements) {
    const next = settlements.get(row.id)
    if (!next || next.entryId !== row.entryId || next.cents !== row.cents ||
        (row.status === 'settled' && (next.status !== 'settled' || next.occurredAt !== row.occurredAt))) {
      throw new Error(`historical receipt changed or disappeared: ${row.sourceId}`)
    }
  }
}

function apply(book: Book, input: Data, ctx: Context) {
  const recorded = stamp(ctx)
  const stage = get(book, input.migrationId)
  const { latest, close } = reconciled(stage, input.reconciliationId)
  if (!stage.applied) {
    for (const old of stages(book)) {
      if (!old.applied) continue
      if (inScope(old.manifest, stage.manifest)) {
        if (old.manifest.cutoff >= stage.manifest.cutoff) throw new Error('snapshot cutoff superseded')
        if (old.activation && !old.rollback) throw new Error('roll back the active routing plan before replacing its snapshot')
        checkReplacement(old.rows, stage.rows)
      } else {
        for (const table of ['partners', 'facts', 'entries', 'settlements'] as const) {
          const ids = new Set((old.carried && table === 'facts' ? book.facts : old.rows[table]).map(row => row.id))
          if (stage.rows[table].some(row => ids.has(row.id))) throw new Error(`canonical ${table} overlap with another source account`)
        }
      }
    }
    stage.applied = { ...recorded, reconciliationId: latest.id }
  }
  return json({ migrationId: stage.id, applied: stage.applied, close, manifest: stage.manifest })
}

function activationPlan(stage: Stage, input: Data, recorded: Stamp) {
  const { latest, close } = reconciled(stage, input.reconciliationId)
  const cutoff = date(input.cutoff, 'cutoff')
  const observedAt = date(input.observedAt, 'observedAt')
  if (cutoff !== stage.manifest.cutoff || observedAt < cutoff || observedAt > recorded.at) {
    throw new Error('invalid cutover observation or cutoff')
  }
  const due = new Map(close.balances.map(row => [row.partnerId, row]))
  const funding = list(input.funding, 'funding').map(item => {
    const row = object(item, 'funding row')
    const partnerId = string(row.partnerId, 'partnerId')
    const balance = due.get(partnerId)
    const dueCents = integer(row.dueCents, 'dueCents', Number.MIN_SAFE_INTEGER)
    const owner = oneOf(row.owner, 'funding owner', ['incumbent', 'rattan'])
    if (!balance || balance.dueCents !== dueCents) throw new Error('missing or inconsistent funding balance')
    due.delete(partnerId)
    const evidence = string(row.evidence, 'funding evidence')
    if (owner === 'incumbent') return { partnerId, dueCents, owner, evidence }
    if (dueCents <= 0 || balance.unresolvedReceipts) throw new Error('Rattan funding needs positive due cents and resolved receipts')
    return {
      partnerId, dueCents, owner, evidence,
      incumbentExclusionEvidence: string(row.incumbentExclusionEvidence, 'incumbentExclusionEvidence'),
    }
  }).sort((a, b) => a.partnerId < b.partnerId ? -1 : Number(a.partnerId !== b.partnerId))
  if (due.size) throw new Error('funding assignment required for every partner')
  const routes: Map<string, Route> = byId(stage.rows.routes)
  const routing = latest.continuity.checks.map(check => {
    const route = routes.get(check.routeId)!
    return {
      routeId: route.id, kind: route.kind, key: route.key, target: route.target, partnerId: route.partnerId,
      termsId: route.termsId, ownerEvidence: check.ownerEvidence, testEvidence: check.testEvidence,
    }
  })
  return {
    reconciliationId: latest.id, cutoff, observedAt, cutoffEvidence: string(input.cutoffEvidence, 'cutoffEvidence'),
    futureFundingEvidence: string(input.futureFundingEvidence, 'futureFundingEvidence'),
    funding, routing,
    ...(input.carry === undefined ? {} : { carry: carryPlan(input.carry) }),
  }
}

function openLive(book: Book, stage: Stage, plan: ReturnType<typeof activationPlan>, ctx: Context) {
  const { problems, ...result } = carry(book, { id: stage.id, rows: stage.rows, cutoff: plan.cutoff,
    observedAt: plan.observedAt, close: stage.close!, funding: plan.funding }, plan.carry!, ctx)
  if (problems.length) {
    throw new Error(`Nothing went live. ${problems.length} to resolve: ${problems.slice(0, 8).join('. ')}`)
  }
  return result
}

function activate(book: Book, input: Data, ctx: Context) {
  const recorded = stamp(ctx)
  const stage = get(book, input.migrationId)
  if (!stage.applied) throw new Error('apply before activation')
  const plan = activationPlan(stage, input, recorded)
  if (stage.rollback) throw new Error('routing already rolled back')
  if (stage.activation) {
    if (!same(stage.activation.plan, plan)) throw new Error('snapshot already activated with different evidence or funding')
  } else {
    if (previous(book, stage.manifest)?.id !== stage.id) throw new Error('snapshot cutoff superseded')
    const snapshots = stages(book)
    if (snapshots.some(row => row.activation && !row.rollback)) throw new Error('another routing plan is active')
    const alreadyAssigned = new Set(snapshots.flatMap(row =>
      (row.activation?.plan.funding ?? []).filter(item => item.owner === 'rattan').map(item => item.partnerId)))
    for (const assignment of plan.funding) {
      if (alreadyAssigned.has(assignment.partnerId)) throw new Error('prior Rattan funding assignment requires separate reconciliation')
      if (assignment.owner === 'rattan' && book.lines.some(line => line.mode === 'live' &&
          line.partnerId === assignment.partnerId && date(line.occurredAt, 'live line occurrence') <= plan.cutoff)) {
        throw new Error('live commission overlap requires separate reconciliation')
      }
    }
    stage.activation = { ...recorded, plan }
    if (plan.carry) {
      const billed = billedHere(book)
      stage.recordedBefore = book.facts.filter(fact => fact.occurredAt <= plan.cutoff && billed.has(fact.id)).map(fact => fact.id)
      stage.carried = openLive(book, stage, plan, ctx)
      condense(stage)
    }
  }
  return json({ migrationId: stage.id, activation: stage.activation, live: stage.carried ?? null,
    ...(!stage.carried && { notice: 'This records the cutover only. No partner, link, code, customer credit or balance is live here.' }) })
}

const billedHere = (book: Book) => new Set(book.extra.billing?.[0]?.owned as string[] | undefined)

// What happened here that the old tool cannot know: its own offerings and partners only, and none of its own last payments.
function missedAtSource(book: Book, stage: Stage, until: string) {
  const since = stage.activation!.plan.cutoff
  const partners = new Set(stage.rows.partners.map(row => row.id))
  const offerings = new Set(stage.rows.terms.map(row => row.offering))
  const before = new Set(stage.recordedBefore), billed = billedHere(book)
  const claims = byId(book.claims), batches = byId(book.batches)
  const creditOf = new Map(book.decisions.map(row => [row.saleId, row.claimId === null ? undefined : claims.get(row.claimId)?.partnerId]))
  return {
    // A record dated before the cutover can still arrive after it.
    payments: book.facts.filter(fact => fact.mode === 'live' && fact.cents > 0 && offerings.has(fact.offering) && fact.occurredAt < until &&
      (fact.occurredAt > since || (billed.has(fact.id) && !before.has(fact.id))))
      .map(({ id, saleId, kind, customer, cents, occurredAt }) => ({ id, saleId, kind, customer, cents, occurredAt, partnerId: creditOf.get(saleId) ?? null }))
      .filter(row => row.partnerId === null || partners.has(row.partnerId)),
    receipts: book.receipts.flatMap(({ id, batchId, status, cents, occurredAt }) => {
      const partnerId = batches.get(batchId)?.partnerId
      return partnerId && partners.has(partnerId) && occurredAt > since && ![`${stage.id}/paid/`, `${stage.id}/incumbent/`].some(own => batchId.startsWith(own))
        ? [{ id, batchId, partnerId, status, cents, occurredAt }] : []
    }),
  }
}

function rollback(book: Book, input: Data, ctx: Context) {
  const recorded = stamp(ctx)
  const stage = get(book, input.migrationId)
  if (!stage.activation) throw new Error('activate before rollback')
  const cutoff = date(input.rollbackCutoff, 'rollbackCutoff')
  if (cutoff < stage.activation.plan.observedAt || cutoff > recorded.at) throw new Error('invalid rollback cutoff')
  const evidence = string(input.rollbackEvidence, 'rollbackEvidence')
  const fundingEvidence = string(input.fundingEvidence, 'fundingEvidence')
  if (stage.rollback) {
    if (stage.rollback.cutoff !== cutoff || stage.rollback.evidence !== evidence ||
        stage.rollback.fundingEvidence !== fundingEvidence) throw new Error('snapshot already rolled back with different evidence')
  } else {
    stage.rollback = { ...recorded, cutoff, evidence, fundingEvidence }
    // Carried links and codes stop earning here from the moment the incumbent takes over again.
    for (const link of book.extra.tracking ?? []) {
      if (link.migrationId === stage.id && String(link.expiresAt) > cutoff) link.expiresAt = cutoff
    }
  }
  const prior = new Map(stage.reconciliations.at(-1)!.continuity.checks.map(check => [check.routeId, check]))
  const restore = stage.activation.plan.routing.map(route => {
    const check = prior.get(route.routeId)!
    return {
      routeId: route.routeId, kind: route.kind, key: route.key, target: check.previousTarget,
      partnerRef: check.previousPartnerRef, evidence: check.previousEvidence,
    }
  })
  // Enter these at the incumbent so no partner loses a sale or is paid twice.
  const sinceCutover = stage.carried && missedAtSource(book, stage, stage.rollback.cutoff)
  return json({ migrationId: stage.id, rollback: stage.rollback, restore, funding: stage.activation.plan.funding,
    ...(sinceCutover && { sinceCutover }) })
}

// Refuse what storage could not keep, with its size, before anything is saved.
const stored = (command: Command): Command => (book, input, ctx) => {
  const before = storedBytes(book)
  const result = command(book, input, ctx)
  const bytes = storedBytes(book)
  if (bytes > storageLimit && bytes > before) {
    throw new Error(`Nothing was saved or went live. The programme would take ${bytes} bytes and storage takes ${storageLimit}. Leave out customers who have cancelled and are past any refund, with their payments and commissions`)
  }
  return result
}

export const commands: Commands = {
  'migration.preview': stored(preview),
  'migration.reconcile': stored(reconcile),
  'migration.apply': stored(apply),
  'migration.activate': stored(activate),
  'migration.rollback': rollback,
}
