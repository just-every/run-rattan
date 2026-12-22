/**
 * Bring an applied snapshot into the live programme at the agreed cutover, so
 * customers, links, codes and unpaid balances go on under the terms they had.
 *
 * Rattan's own rules post every carried commission. A sale whose carried
 * commission differs from the source by one cent stops the whole activation and
 * is named, so nothing is misstated or half moved. Paid history becomes settled
 * statements and cannot be paid again. A balance the incumbent still pays is
 * reserved until its payment is observed. Memberships arrive without contacts,
 * so nobody gains access. No message is sent and no funds move.
 */
import { decide, commands as decisions } from '../decision/index.ts'
import { evaluatePolicy } from '../decision/policy.ts'
import { plan as ledger } from '../commission/ledger.ts'
import { append } from '../membership/records.ts'
import type { Book, Claim, Context, Data, Fact, Partner, Terms } from '../model.ts'
import type { Close } from './close.ts'
import { reserveIncumbent, settlePaid, type Opening } from './opening.ts'
import { byId, date, list, object, onlyFields, string, type ImportedFact, type Rows } from './rows.ts'

export interface CarryPlan {
  evidence: string
  linksExpireAt: string
  leave: { id: string; reason: string }[]
  disputes: { saleId: string; claimId: string; evidence: string; actor: string; occurredAt: string }[]
}
export interface Funding { partnerId: string; dueCents: number; owner: 'incumbent' | 'rattan'; evidence: string }
export interface Move { id: string; rows: Rows; cutoff: string; observedAt: string; close: Close; funding: Funding[] }

export function leavePlan(value: unknown): CarryPlan['leave'] {
  return list(value ?? [], 'leave').map(item => {
    const row = object(item, 'leave row')
    onlyFields(row, ['id', 'reason'], 'leave row')
    return { id: string(row.id, 'leave id'), reason: string(row.reason, 'leave reason') }
  })
}

export function carryPlan(value: unknown): CarryPlan {
  const input = object(value, 'carry')
  onlyFields(input, ['evidence', 'linksExpireAt', 'leave', 'disputes'], 'carry')
  return {
    evidence: string(input.evidence, 'carry evidence'), linksExpireAt: date(input.linksExpireAt, 'carry linksExpireAt'),
    leave: leavePlan(input.leave),
    disputes: list(input.disputes ?? [], 'carry disputes').map(item => {
      const row = object(item, 'carry dispute')
      onlyFields(row, ['saleId', 'claimId', 'evidence', 'actor', 'occurredAt'], 'carry dispute')
      return {
        saleId: string(row.saleId, 'dispute saleId'), claimId: string(row.claimId, 'dispute claimId'),
        evidence: string(row.evidence, 'dispute evidence'), actor: string(row.actor, 'dispute actor').toLowerCase(),
        occurredAt: date(row.occurredAt, 'dispute occurredAt'),
      }
    }),
  }
}

const termFields = ['programme', 'track', 'offering', 'windowDays', 'holdDays', 'renewalDays', 'rateBps', 'bounty',
  'minimum', 'precedence', 'bountyRefund'] as const
const sum = (rows: { cents: number }[]) => rows.reduce((total, row) => total + row.cents, 0)
const usd = (cents: number) => `${cents} cents`

function checkTerms(book: Book, rows: Rows, problems: string[]) {
  for (const wanted of rows.terms) {
    const live = book.terms.find(row => row.id === wanted.id)
    if (!live) problems.push(`terms ${wanted.id} are not published. The owner publishes them with programme.publish under the same id`)
    else {
      const changed: string[] = termFields.filter(name => live[name] !== wanted[name])
      if (Date.parse(live.effectiveAt) !== Date.parse(wanted.effectiveAt)) changed.push('effectiveAt')
      if (changed.length) problems.push(`published terms ${wanted.id} differ from the source in ${changed.join(', ')}`)
    }
  }
}

function addPartners(book: Book, rows: Rows, ctx: Context, problems: string[]) {
  for (const { sourceId: _, noContact, email, ...row } of rows.partners) {
    const existing = book.partners.find(partner => partner.id === row.id)
    if (existing) {
      if (existing.termsId !== row.termsId || Date.parse(existing.acceptedAt) !== Date.parse(row.acceptedAt) ||
          (existing.endedAt === undefined) !== (row.endedAt === undefined)) {
        problems.push(`partner ${row.id} already has a different membership here`)
      }
    } else {
      const partner: Partner = structuredClone(row)
      book.partners.push(partner)
      append(book, { kind: 'import', partnerId: row.id, partner: structuredClone(partner), ownerEmail: ctx.actor, actor: ctx.actor, at: ctx.now })
    }
    if (noContact !== undefined) {
      (book.extra['partner.no_contact'] ??= []).push({ partnerId: row.id, email, evidence: noContact, actor: ctx.actor, recordedAt: ctx.now })
    }
  }
}

const liveFact = ({ id, saleId, kind, customer, offering, occurredAt, cents, evidence }: ImportedFact): Fact =>
  ({ id, saleId, kind, customer, offering, occurredAt, cents, evidence, mode: 'live' })

function creditSales(book: Book, migrationId: string, sales: ImportedFact[], earned: Set<string>, ctx: Context, problems: string[]) {
  for (const { id: saleId, claimId, saleType, evidence, occurredAt } of sales) {
    // The incumbent credited it then. Dating it today would look like a ruling on an open dispute.
    const then = { ...ctx, now: occurredAt }
    if (!earned.has(saleId)) {
      // A void is the incumbent's ruling. Recorded as a correction, it holds for this customer's later payments too.
      if (saleType === 'first') {
        const evidenceId = `${migrationId}/withheld/${saleId}`
        ;(book.extra['decision.correction_evidence'] ??= []).push({ id: evidenceId, saleId, claimId: null, evidence })
        decisions['claim.resolve'](book, { saleId, claimId: null, evidenceId }, then)
      } else decisions['claim.resolve'](book, { saleId }, then)
      continue
    }
    const agrees = decide(book, saleId).claimId === claimId
    const check = evaluatePolicy(book, book.facts.find(fact => fact.id === saleId)!).candidates.find(row => row.claim.id === claimId)?.check
    if (check?.status !== 'eligible') {
      problems.push(`sale ${saleId} cannot keep its credit under claim ${claimId}. ${check?.reason ?? 'The claim is missing.'}`)
    } else if (agrees) decisions['claim.resolve'](book, { saleId }, then)
    // The incumbent already decided between competing claims. Keep its outcome and the challenge.
    else if (saleType === 'first') decisions['claim.resolve'](book, { saleId, claimId, evidenceId: claimId }, then)
    else problems.push(`renewal ${saleId} is credited to ${claimId}, and its first sale is not`)
  }
}

// Post through the native ledger, then compare each sale with the incumbent's commission.
function postCommission(book: Book, move: Move, sales: ImportedFact[], problems: string[]): { opening: Opening; kept: string[] } {
  const { rows, cutoff } = move
  const facts = byId(rows.facts)
  const source = new Map<string, typeof rows.entries>()
  const withEntry = new Set<string>()
  for (const entry of rows.entries) {
    if (entry.factId === undefined) continue
    const { saleId } = facts.get(entry.factId)!
    withEntry.add(entry.factId)
    source.set(saleId, [...source.get(saleId) ?? [], entry])
  }
  const carried = new Set(sales.map(sale => sale.id))
  const cents = (result: ReturnType<typeof ledger>) => {
    const totals = new Map<string, number>()
    for (const line of result.lines) totals.set(line.saleId, (totals.get(line.saleId) ?? 0) + line.cents)
    return totals
  }
  let result = ledger(book)
  let posted = cents(result)
  const differs = (saleId: string) => (posted.get(saleId) ?? 0) !== sum(source.get(saleId) ?? [])
  // Some products leave a commission alone when its payment is refunded later. Keep that outcome.
  const kept = rows.facts.filter(fact => fact.kind === 'refund' && carried.has(fact.saleId) &&
    !withEntry.has(fact.id) && differs(fact.saleId)).map(fact => fact.id)
  if (kept.length) {
    book.facts = book.facts.filter(fact => !kept.includes(fact.id))
    result = ledger(book)
    posted = cents(result)
  }
  for (const issue of result.issues) if (carried.has(issue.saleId)) problems.push(`sale ${issue.saleId}: ${issue.reason}`)
  for (const saleId of carried) {
    if (differs(saleId)) problems.push(`sale ${saleId} earned ${usd(sum(source.get(saleId) ?? []))} at the source and ${usd(posted.get(saleId) ?? 0)} under its terms`)
  }

  const paidAt = new Map<string, string>()
  const entries = byId(rows.entries)
  for (const row of rows.settlements) {
    const factId = entries.get(row.entryId)!.factId
    if (row.status === 'settled' && factId) paidAt.set(facts.get(factId)!.saleId, row.occurredAt)
  }
  const audits = new Map(result.audit.map(row => [row.lineId, row]))
  for (const line of result.lines) {
    if (!carried.has(line.saleId)) continue
    const entry = source.get(line.saleId)?.[0]
    const paid = paidAt.get(line.saleId)
    if (entry?.status === 'pending' && line.maturesAt <= cutoff) problems.push(`sale ${line.saleId} is pending at the source and its hold has ended. Take a fresh export`)
    if (entry?.status === 'due' && line.maturesAt > cutoff) line.maturesAt = cutoff
    if (paid && line.occurredAt <= paid && line.maturesAt > paid) line.maturesAt = paid
    book.lines.push(line)
    ;(book.extra.commission ??= []).push(audits.get(line.id)!)
  }
  return { kept, opening: { lines: book.lines.filter(line => carried.has(line.saleId) && line.mode === 'live'), facts, entries } }
}

function addRoutes(book: Book, move: Move, input: CarryPlan, ctx: Context, problems: string[]) {
  const partners = byId(move.rows.partners)
  const terms = byId(move.rows.terms)
  if (Date.parse(input.linksExpireAt) <= Date.parse(ctx.now)) problems.push('linksExpireAt has passed, so no moved link or code would earn. Use a future date')
  const links = book.extra.tracking ??= []
  const targets = book.extra['tracking.targets'] ??= []
  const codes = book.extra['tracking.codes'] ??= []
  for (const route of move.rows.routes) {
    if (route.disposition !== 'transfer') continue
    const code = route.kind === 'checkout-code' ? route.key : undefined
    if (links.some(link => link.id === route.id || (code !== undefined && link.code === code))) {
      problems.push(`route ${route.id} is already in use here`)
      continue
    }
    const url = new URL(route.target).href
    if (!targets.some(target => target.url === url)) targets.push({ url, evidence: route.evidence, actor: ctx.actor, recordedAt: ctx.now })
    // It was already in circulation, so evidence from before the cutover still counts.
    const issuedAt = [partners.get(route.partnerId)!.acceptedAt, terms.get(route.termsId)!.effectiveAt].sort().at(-1)!
    links.push({
      partnerId: route.partnerId, id: route.id, url, expiresAt: input.linksExpireAt, requestId: `${move.id}/${route.id}`,
      termsId: route.termsId, actor: ctx.actor, issuedAt, migrationId: move.id,
      ...(code === undefined ? { sharedUrl: route.key }
        : { code, codeEvidence: route.evidence, codeMappedAt: issuedAt, codeMappedBy: ctx.actor }),
    })
    if (code !== undefined && !codes.some(row => row.code === code)) codes.push({ code, evidence: route.evidence, actor: ctx.actor, recordedAt: ctx.now })
  }
}

function addDisputes(book: Book, input: CarryPlan, problems: string[]) {
  for (const { saleId, claimId, evidence, actor, occurredAt } of input.disputes) {
    const claim = book.claims.find(row => row.id === claimId)
    if (!claim || !book.decisions.find(row => row.saleId === saleId)?.considered.includes(claimId)) {
      problems.push(`dispute on sale ${saleId} needs the partner's own claim for that customer. ${claimId} is not one`)
    } else (book.extra['decision.disputes'] ??= []).push({ saleId, claimId, partnerId: claim.partnerId, evidence, actor, occurredAt })
  }
}

// The opening position must equal the reconciled close for every partner.
function checkBalances(book: Book, move: Move, opening: Opening, left: Map<string, string>, problems: string[]) {
  const owedAtSource: { partnerId: string; dueCents: number; pendingCents: number }[] = []
  for (const { partnerId, dueCents, pendingCents } of move.close.balances) {
    const lines = opening.lines.filter(line => line.partnerId === partnerId)
    const batches = new Set(book.batches.filter(batch => batch.partnerId === partnerId && batch.mode === 'live').map(batch => batch.id))
    const settled = sum(book.receipts.filter(row => batches.has(row.batchId) && row.status === 'settled'))
    const due = sum(lines.filter(line => line.maturesAt <= move.cutoff)) - settled
    const held = sum(lines.filter(line => line.maturesAt > move.cutoff))
    const stays = move.rows.entries.filter(entry => entry.partnerId === partnerId && left.has(entry.id))
    const dueThere = sum(stays.filter(entry => entry.status === 'due')) -
      sum(move.rows.settlements.filter(row => row.status === 'settled' && stays.some(entry => entry.id === row.entryId)))
    const heldThere = sum(stays.filter(entry => entry.status === 'pending'))
    const owner = move.funding.find(row => row.partnerId === partnerId)?.owner
    if (dueThere && owner === 'rattan') {
      problems.push(`partner ${partnerId} has ${usd(dueThere)} due on entries left at the source, so the incumbent must own its balance`)
    }
    if (dueThere || heldThere) owedAtSource.push({ partnerId, dueCents: dueThere, pendingCents: heldThere })
    if (due !== dueCents - dueThere || held !== pendingCents - heldThere) {
      problems.push(`partner ${partnerId} would open with ${usd(due)} due and ${usd(held)} held. The source has ${dueCents} and ${pendingCents}, with ${dueThere} and ${heldThere} left there`)
    }
  }
  return owedAtSource
}

/** Returns what arrived and what stayed behind. Problems are reported together and stop the carry. */
export function carry(book: Book, move: Move, input: CarryPlan, ctx: Context) {
  const problems: string[] = []
  const { rows } = move
  const leave = new Map(input.leave.map(row => [row.id, row.reason]))
  const facts = byId(rows.facts)
  const known = new Set([...rows.claims, ...rows.entries].map(row => row.id))
  for (const id of leave.keys()) if (!known.has(id)) problems.push(`leave names ${id}, which is neither a claim nor an entry`)
  checkTerms(book, rows, problems)
  addPartners(book, rows, ctx, problems)

  const claims = rows.claims.filter(claim => !leave.has(claim.id))
  for (const { sourceId: _, status: _status, ...claim } of claims) {
    if (book.claims.some(row => row.id === claim.id)) problems.push(`claim ${claim.id} already exists here`)
    else book.claims.push(structuredClone(claim) as Claim)
  }
  const earned = new Set(rows.entries.flatMap(entry => entry.factId === undefined ? [] : [facts.get(entry.factId)!.saleId]))
  // A single renewal the incumbent did not pay on has no ruling here that would hold, so it stays history.
  const unpaidRenewals = new Set(rows.facts.filter(fact => fact.kind === 'sale' && fact.saleType === 'renewal' &&
    !leave.has(fact.claimId) && !earned.has(fact.id) && earned.has(fact.originalSaleId!)).map(fact => fact.id))
  // The source keeps these payments. One already recorded here stays as it is.
  const stayed = rows.facts.filter(fact => leave.has(fact.claimId) && !book.facts.some(row => row.id === fact.id))
  const moving = rows.facts.filter(fact => !leave.has(fact.claimId) && !unpaidRenewals.has(fact.saleId))
  for (const fact of moving) {
    if (book.facts.some(row => row.id === fact.id)) problems.push(`payment ${fact.id} already exists here`)
    else book.facts.push(liveFact(fact))
  }
  // Entries without a payment cannot be recomputed. Unpaid ones need an explicit decision.
  const left = new Map<string, string>()
  const paid = new Set(rows.settlements.filter(row => row.status === 'settled').map(row => row.entryId))
  for (const entry of rows.entries) {
    const claimId = entry.factId === undefined ? undefined : facts.get(entry.factId)!.claimId
    const subject = claimId ?? entry.id
    const reason = leave.get(subject)
    if (reason !== undefined) left.set(entry.id, reason)
    else if (leave.has(entry.id)) problems.push(`entry ${entry.id} belongs to a customer payment, so leave its claim ${subject} instead`)
    else if (entry.status === 'provider-held') problems.push(`entry ${entry.id} is held by the provider. Leave it there by naming ${subject} in leave`)
    else if (entry.factId === undefined && !paid.has(entry.id)) problems.push(`entry ${entry.id} (${usd(entry.cents)}) has no payment behind it. Name it in leave and settle it with the incumbent`)
    else if (entry.factId === undefined) left.set(entry.id, 'Paid at the source with no customer payment behind it.')
  }
  const sales = moving.filter(fact => fact.kind === 'sale')
    .sort((a, b) => a.occurredAt < b.occurredAt ? -1 : Number(a.occurredAt !== b.occurredAt))
  if (!problems.length) creditSales(book, move.id, sales, earned, ctx, problems)
  let kept: string[] = []
  let owedAtSource: ReturnType<typeof checkBalances> = []
  let awaitingIncumbent: ReturnType<typeof reserveIncumbent> = []
  if (!problems.length) {
    const posted = postCommission(book, move, sales, problems)
    kept = posted.kept
    settlePaid(book, move, posted.opening, ctx, problems)
    owedAtSource = checkBalances(book, move, posted.opening, left, problems)
    if (!problems.length) awaitingIncumbent = reserveIncumbent(book, move, posted.opening,
      new Map(owedAtSource.map(row => [row.partnerId, row.dueCents])), ctx, problems)
  }
  addRoutes(book, move, input, ctx, problems)
  if (!problems.length) addDisputes(book, input, problems)

  const count = (kind: Fact['kind']) => moving.filter(fact => fact.kind === kind && !kept.includes(fact.id)).length
  const transferred = rows.routes.filter(route => route.disposition === 'transfer')
  const total = (key: 'dueCents' | 'pendingCents') => move.close.balances.reduce((cents, row) => cents + row[key], 0)
  return {
    problems,
    carried: {
      partners: rows.partners.length, claims: claims.length, sales: count('sale'), refunds: count('refund'),
      links: transferred.filter(route => route.kind !== 'checkout-code').length,
      codes: transferred.filter(route => route.kind === 'checkout-code').length, disputes: input.disputes.length,
      dueCents: total('dueCents') - owedAtSource.reduce((cents, row) => cents + row.dueCents, 0),
      heldCents: total('pendingCents') - owedAtSource.reduce((cents, row) => cents + row.pendingCents, 0),
      settledCents: sum(rows.settlements.filter(row => row.status === 'settled' && !left.has(row.entryId))),
    },
    awaitingIncumbent,
    // Rattan will never pay these. Settle them with the partner before the incumbent closes.
    owedAtSource,
    // An ended membership keeps the customers it already earned unless their claims stay behind.
    endedButEarning: rows.partners.filter(row => row.endedAt && claims.some(claim => claim.partnerId === row.id)).map(row => row.id),
    noContact: rows.partners.filter(row => row.noContact !== undefined).map(row => row.id),
    left: [
      ...input.leave, ...[...left].filter(([id]) => !leave.has(id)).map(([id, reason]) => ({ id, reason })),
      ...stayed.map(({ id, claimId }) => ({ id, payment: true, reason: `It belongs to ${claimId}, which stays at the source. If a feed sends it again it stays out.` })),
      ...[...unpaidRenewals].map(id => ({ id, payment: true, reason: 'The source paid no commission on this renewal. If a feed sends it again it stays out.' })),
      ...kept.map(id => ({ id, payment: true, reason: 'The source left the commission alone after this refund. If a feed sends it again it stays out.' })),
      ...rows.routes.filter(route => route.disposition === 'retain').map(route => ({ id: route.id, reason: route.reason! })),
    ] as { id: string; reason: string; payment?: true }[],
  }
}

/**
 * The live books now hold every carried record, and the revision written by
 * migration.apply keeps the whole snapshot. Keep only what a retry or rollback
 * reads, because the programme is stored as one value with a fixed limit.
 */
export function condense(stage: { rows: Rows; close: Close | null; reconciliations: unknown[] }) {
  stage.rows = { ...stage.rows, claims: [], facts: [], entries: [], settlements: [] }
  if (stage.close) stage.close = { ...stage.close, periods: [] }
  stage.reconciliations = stage.reconciliations.slice(-1)
}

// Each revision stores the whole programme as one value. Cloudflare D1 refuses a row
// over 2,000,000 bytes, and the row also holds who changed it and when.
export const storageLimit = 1_999_000
export const storedBytes = (book: Book) => new TextEncoder().encode(JSON.stringify(book)).length

// The route checks, funding and last payments that reconcile and activate add. Preview has not seen them yet.
function cutoverRecords({ rows, close }: Pick<Move, 'rows' | 'close'>) {
  const routes = rows.routes.filter(route => route.disposition === 'transfer').map(({ id, kind, key, target, partnerId, termsId, evidence }) => ({
    check: { routeId: id, checkedAt: evidence, observedKey: key, observedPartnerId: partnerId, observedOffering: evidence, observedTarget: target, ownerEvidence: evidence,
      testEvidence: evidence, previousPartnerRef: partnerId, previousTarget: target, previousEvidence: evidence, matched: true },
    route: { routeId: id, kind, key, target, partnerId, termsId, ownerEvidence: evidence, testEvidence: evidence },
  }))
  const settled = new Set(rows.settlements.filter(row => row.status === 'settled').map(row => row.entryId))
  const lastPayments = rows.entries.filter(entry => entry.status === 'due' && !settled.has(entry.id)).map(({ id, partnerId, occurredAt, evidence }) => ({
    lineId: id, saleId: id, factId: id, termsId: partnerId, basis: 100_000, cents: 10_000, remainingCents: 10_000, occurredAt, maturesAt: occurredAt,
    reason: 'Collected revenue', factKind: 'sale', sourceEvidence: evidence, minimumCents: 10_000, hold: null, payableCents: 10_000,
    receipt: { id: partnerId, batchId: partnerId, recordedAt: occurredAt, recordedBy: evidence },
  }))
  return { routes, lastPayments, funding: close.balances.map(({ partnerId, dueCents }) => ({ partnerId, dueCents, owner: 'incumbent', evidence: 'rewardful/last-run' })) }
}

/** The same carry on a copy with the source's own terms, so an agent can see problems before any cutover. */
export function rehearse(book: Book, move: Omit<Move, 'observedAt' | 'funding'>, leave: CarryPlan['leave'], ctx: Context) {
  const copy = structuredClone(book)
  for (const { sourceId: _, ...row } of move.rows.terms) if (!copy.terms.some(terms => terms.id === row.id)) copy.terms.push(row as Terms)
  const { problems, ...result } = carry(copy, { ...move, observedAt: move.cutoff, funding: [] },
    { evidence: 'rehearsal', linksExpireAt: '9999-12-31T23:59:59.999Z', leave, disputes: [] }, ctx)
  const stage = copy.extra.migration?.find(row => row.id === move.id)
  if (stage) condense(stage as unknown as Parameters<typeof condense>[0])
  const estimatedBytes = storedBytes(copy) + new TextEncoder().encode(JSON.stringify([cutoverRecords(move), result])).length
  if (estimatedBytes > storageLimit) {
    problems.push(`the programme would need about ${estimatedBytes} bytes and storage takes ${storageLimit}. Leave claims for customers who have cancelled and are past any refund`)
  }
  const summary: Data = {
    ready: problems.length === 0, problems: problems.slice(0, 20), problemCount: problems.length,
    carried: result.carried, endedButEarning: result.endedButEarning, owedAtSource: result.owedAtSource, left: result.left, storage: { estimatedBytes, limitBytes: storageLimit },
  }
  return summary
}
