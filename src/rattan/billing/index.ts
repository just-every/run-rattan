/**
 * PARTNER-007. Commands are flat and company scoped.
 *
 * source.configure {sourceId: "stripe-us", provider: "stripe", account: "acct_example",
 *   mode: "live", endpoint: "direct", prices: [{priceId: "price_basic", offering: "basic"}]}
 * A null offering explicitly excludes that price. Existing price mappings are immutable.
 * source.reconcile {facts: [{id: "wire-42", saleId: "wire-42", customer: "customer-7",
 *   offering: "basic", occurredAt: "2026-01-02T12:00:00Z", kind: "sale", cents: 2500,
 *   evidence: "bank receipt 42", mode: "live"}]}
 * An amount recorded in error takes corrections: [{id: "wire-42", cents: 2000,
 *   reason: "Tax was included", evidence: "invoice 42"}]. Zero cents withdraws a record
 *   that should not exist. The replaced amount, reason and actor stay with the receipt.
 *   A real refund is a refund fact, never a correction.
 *
 * The host authorizes mappings and binds each Stripe signing secret to one source and
 * book. For direct Stripe endpoints that omit account, that binding establishes the
 * account. Supply the original body bytes and server time to ingestStripeWebhook on a
 * private book copy, then save against its revision. Only the host holds the secret.
 * Where a Stripe snapshot omits or paginates lines, the host can attach an authenticated
 * complete list using recordStripeLineRead. Call it only from trusted server-side code
 * with data read from the event's exact account, mode and Checkout session or invoice.
 *
 * Mapped references optionally record CRM wins and settlement links by source identity.
 * source.inspect accepts sourceId, from (inclusive), to (exclusive), offset, limit,
 * and, for a Stripe source, expectedEventIds from an independent provider manifest.
 * Period filters apply to receipts and references. Discrepancies show the current state.
 * Without a manifest, receipt freshness alone cannot establish feed coverage.
 */
import { isCompany } from '../access.ts'
import { nearClaims, nearNext } from '../decision/near.ts'
import type { Book, Commands, Context, Data, Fact } from '../model.ts'
import type { Correction } from './corrections.ts'
import { deliveredBeside, refundNotices, sameDaySales } from './duplicates.ts'
import { fields, key, money, required, utc } from './input.ts'
import { projectStripe } from './project.ts'
import type { Discrepancy, Uncounted } from './project.ts'
import { allocation, observe } from './stripe.ts'
import type { StripeReceipt } from './stripe.ts'
import { verify } from './webhook.ts'
import type { StripeScope, StripeWebhook } from './webhook.ts'

export type { StripeWebhook } from './webhook.ts'

type Scope = StripeScope | { sourceId: string; provider: 'mapped'; mode: Fact['mode'] }
type Source = Scope & {
  configuredAt: string
  configuredBy: string
  updatedAt: string
  updatedBy: string
}
type Authority = { sourceId: string | null; actor: string; receivedAt: string }
type Mapped = Authority & { fact: Fact; corrections?: Correction[] }
type Reference = {
  id: string
  kind: 'crm' | 'settlement'
  saleId: string | null
  customer?: string
  offering?: string
  mode: Fact['mode']
  occurredAt: string
  evidence: string
}
type Issue = { saleId: string; factId: string; reason: string }
type LinkedReference = Authority & { reference: Reference }
type Failure = { sourceId: string; reason: string; count: number; lastAt: string }
type State = {
  sources: Source[]
  stripe: StripeReceipt[]
  mapped: Mapped[]
  references: LinkedReference[]
  failures: Failure[]
  owned: string[]
}

function state(book: Book): State {
  return book.extra.billing?.[0] as State | undefined ??
    { sources: [], stripe: [], mapped: [], references: [], failures: [], owned: [] }
}

function requireOperator(ctx: Context): void {
  if (!isCompany(ctx)) throw new Error('Company owner or delegate required')
}

function date(value: unknown): string {
  const result = utc(value)
  if (!result) throw new Error('Invalid UTC timestamp')
  return result
}

function mode(value: unknown): Fact['mode'] {
  if (value !== 'live' && value !== 'test' && value !== 'shadow') throw new Error('Invalid billing mode')
  return value
}

function batch(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 1000) throw new Error('Invalid billing batch')
  return Array.from(value)
}

function order(a: string, b: string): number {
  return a < b ? -1 : Number(a > b)
}

function sameFact(a: Fact, b: Fact): boolean {
  return a.id === b.id && a.saleId === b.saleId && a.customer === b.customer && a.offering === b.offering &&
    utc(a.occurredAt) === utc(b.occurredAt) && a.kind === b.kind && a.cents === b.cents && a.mode === b.mode
}

function matchingSale(sale: Fact, value: Pick<Reference, 'mode' | 'customer' | 'offering'>): boolean {
  return sale.kind === 'sale' && sale.mode === value.mode &&
    (value.customer === undefined || sale.customer === value.customer) &&
    (value.offering === undefined || sale.offering === value.offering)
}

function project(book: Book, data: State) {
  const owned = new Set(data.owned)
  const base = book.facts.filter(fact => !owned.has(fact.id))
  const existing = new Map(base.map(fact => [fact.id, fact]))
  const candidates = new Map<string, { fact: Fact; sourceId: string | null }[]>()
  const discrepancies: Discrepancy[] = []
  const reported: (Uncounted & Pick<Fact, 'mode'>)[] = []
  const uncounted: Issue[] = []
  const links = new Map<string, Set<string>>()
  const register = (fact: Fact, sourceId: string | null) => {
    const list = candidates.get(fact.id)
    if (list) list.push({ fact, sourceId })
    else candidates.set(fact.id, [{ fact, sourceId }])
  }

  const receipts = new Map<string, StripeReceipt[]>()
  for (const row of data.stripe) {
    const list = receipts.get(row.sourceId)
    if (list) list.push(row)
    else receipts.set(row.sourceId, [row])
  }
  for (const source of data.sources) {
    if (source.provider !== 'stripe') continue
    const result = projectStripe(source, receipts.get(source.sourceId) ?? [])
    for (const fact of result.facts) register(fact, source.sourceId)
    for (const issue of result.discrepancies) discrepancies.push(issue)
    for (const row of result.uncounted) reported.push({ ...row, mode: source.mode })
    for (const [id, sales] of result.links) links.set(key(source.sourceId, id), sales)
  }
  const mapped = [...data.mapped].sort((a, b) => order(a.sourceId ?? '', b.sourceId ?? ''))
  for (const { fact, sourceId } of mapped) register(fact, sourceId)

  // A payment or refund a move left out changed nothing at the old tool. A feed that sends it again must not either.
  const settledBefore = new Set((book.extra.migration ?? []).flatMap(row =>
    (row.carried as { left: { id: string; payment?: true }[] } | undefined)?.left.filter(item => item.payment).map(item => item.id) ?? []))
  const accepted = new Map<string, { fact: Fact; sourceId: string | null }>()
  for (const [id, rows] of candidates) {
    if (settledBefore.has(id)) {
      for (const { fact, sourceId } of rows) discrepancies.push({ sourceId, id, saleId: fact.saleId, reason: 'left_at_previous_tool' })
      continue
    }
    const previous = existing.get(id)
    const exemplar = previous ?? rows[0].fact
    if (rows.some(row => !sameFact(row.fact, exemplar))) {
      for (const { fact, sourceId } of rows) {
        discrepancies.push({ sourceId, id, saleId: fact.saleId, reason: 'fact_identity_conflict' })
      }
      // The provider's own later word on money that went back replaces what was entered for it by hand.
      if (!previous && exemplar.kind !== 'sale') accepted.set(id, rows[0])
    } else if (!previous) {
      accepted.set(id, rows[0])
    }
  }

  const saleFor = (saleId: string) => existing.get(saleId) ?? accepted.get(saleId)?.fact
  const generated: Fact[] = []
  for (const { fact, sourceId } of accepted.values()) {
    if (fact.kind !== 'sale') {
      const sale = saleFor(fact.saleId)
      if (!sale || !matchingSale(sale, fact) || fact.cents > sale.cents) {
        discrepancies.push({
          sourceId, id: fact.id, saleId: fact.saleId,
          reason: sale ? 'adjustment_sale_mismatch' : 'adjustment_awaiting_sale',
        })
        continue
      }
    }
    generated.push(fact)
  }

  for (const { reference, sourceId } of data.references) {
    const sale = reference.saleId ? saleFor(reference.saleId) : undefined
    if (!sale || !matchingSale(sale, reference)) {
      discrepancies.push({
        sourceId, id: reference.id, ...(reference.saleId ? { saleId: reference.saleId } : {}),
        reason: sale ? 'reference_sale_mismatch' : 'reference_sale_required',
      })
    }
  }

  generated.sort((a, b) => Number(b.kind === 'sale') - Number(a.kind === 'sale') ||
    order(a.occurredAt, b.occurredAt) || order(a.id, b.id))
  const origins = new Map([...candidates].map(([id, rows]) => [id, rows.map(row => row.sourceId)]))
  const facts = [...base, ...generated], settled = new Set([...settledBefore, ...facts.map(fact => fact.id)])
  for (const { id, kind, saleIds, settledBy, mode } of reported) {
    const saleId = saleIds.find(name => { const sale = saleFor(name); return sale?.kind === 'sale' && sale.mode === mode })
    if (!saleId || settledBy.some(name => settled.has(name) || candidates.has(name))) continue
    uncounted.push({ saleId, factId: id, reason: `The billing source reported a ${kind} that is not counted yet, ${id}. `
      + `Record it with source.reconcile: kind "${kind}", exactly that id, this saleId and the cents without tax that are not on file yet, or 0 if there are none. Then run commission.reconcile`
      + (kind === 'dispute' ? '. Record how it ends the same way, as kind "won" or "lost" with its own id' : '') })
  }
  for (const { fact } of accepted.values()) {
    if (fact.kind === 'sale' || fact.kind === 'won' || !fact.cents || settled.has(fact.id) || saleFor(fact.saleId)?.kind !== 'sale') continue
    uncounted.push({ saleId: fact.saleId, factId: fact.id, reason: `The recorded ${fact.kind} ${fact.id} does not fit this sale, so it is not counted. `
      + 'Send data.corrections to source.reconcile with its right cents, or 0 to withdraw it. Then record it under a new id with the customer, offering and mode of the sale' })
  }
  return { facts, owned: generated.map(fact => fact.id), discrepancies, links, origins, uncounted }
}

/** Refunds and disputes that were received for a sale on file and do not lower its commission yet. */
export function uncountedReturns(book: Book): Issue[] {
  const current = state(book)
  return current.stripe.length || current.mapped.length ? project(book, current).uncounted : []
}

function save(book: Book, next: State) {
  const result = project(book, next)
  book.facts = result.facts
  book.extra.billing = [{ ...next, owned: result.owned }]
  return result
}

function configure(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  const common = 'sourceId provider mode'
  const data = fields(input, input.provider === 'stripe' ? common + ' account endpoint prices' : common)
  const sourceId = required(data.sourceId, 'sourceId')
  const selectedMode = mode(data.mode)
  const current = state(book)
  const previous = current.sources.find(source => source.sourceId === sourceId)
  if (previous && (previous.provider !== data.provider || previous.mode !== selectedMode)) {
    throw new Error('Source identity is immutable')
  }

  let scope: Scope
  if (data.provider === 'mapped') {
    scope = { sourceId, provider: 'mapped', mode: selectedMode }
  } else if (data.provider === 'stripe' && selectedMode !== 'shadow') {
    const account = required(data.account, 'Stripe account')
    const storedEndpoint = previous?.provider === 'stripe' ? previous.endpoint : 'connect'
    const endpoint = data.endpoint === undefined ? storedEndpoint : data.endpoint
    if (endpoint !== 'direct' && endpoint !== 'connect') throw new Error('Invalid Stripe endpoint type')
    if (previous?.provider === 'stripe' && (previous.account !== account || previous.endpoint !== endpoint)) {
      throw new Error('Stripe scope is immutable')
    }
    if (current.sources.some(source => source.provider === 'stripe' && source.sourceId !== sourceId &&
        source.account === account && source.mode === selectedMode)) throw new Error('Stripe scope already configured')
    const prices = new Map(previous?.provider === 'stripe' ? previous.prices.map(p => [p.priceId, p.offering]) : [])
    for (const row of batch(data.prices === undefined ? [] : data.prices)) {
      const price = fields(row, 'priceId offering')
      const priceId = required(price.priceId, 'priceId')
      const offering = price.offering === null ? null : required(price.offering, 'offering')
      if (prices.has(priceId) && prices.get(priceId) !== offering) throw new Error('Price mapping is immutable')
      prices.set(priceId, offering)
    }
    scope = {
      sourceId, provider: 'stripe', mode: selectedMode, account, endpoint,
      prices: [...prices].map(([priceId, offering]) => ({ priceId, offering })),
    }
  } else {
    throw new Error('Unsupported billing source')
  }

  if (previous && (scope.provider === 'mapped' ||
      (previous.provider === 'stripe' && scope.prices.length === previous.prices.length))) return previous

  const updatedAt = date(ctx.now)
  const updatedBy = required(ctx.actor, 'operator email', 320)
  const source: Source = {
    ...scope, configuredAt: previous?.configuredAt ?? updatedAt,
    configuredBy: previous?.configuredBy ?? updatedBy, updatedAt, updatedBy,
  }
  const sources = previous ? current.sources.map(row => row === previous ? source : row) : [...current.sources, source]
  save(book, { ...current, sources })
  return source
}

function mappedFact(value: unknown, receivedAt: string, source?: Source): Fact {
  const input = fields(value, 'id saleId customer offering occurredAt kind cents evidence mode')
  const id = required(input.id, 'Fact id', 1024)
  const saleId = required(input.saleId, 'saleId', 1024)
  const kind = input.kind
  if (kind !== 'sale' && kind !== 'refund' && kind !== 'dispute' && kind !== 'won' && kind !== 'lost') {
    throw new Error('Invalid billing fact kind')
  }
  if ((kind === 'sale') !== (id === saleId)) throw new Error('Sale fact id must equal saleId and adjustments need distinct ids')
  const cents = money(input.cents)
  const occurredAt = date(input.occurredAt)
  const factMode = mode(input.mode)
  // A refund or dispute of tax alone returns nothing that earned commission.
  const nothing = cents === 0 && (kind === 'refund' || kind === 'dispute')
  if (!cents && !nothing || occurredAt > receivedAt || (source && factMode !== source.mode)) throw new Error('Invalid billing fact amount, time or scope')
  return {
    id, saleId, kind, cents, occurredAt, mode: factMode,
    customer: required(input.customer, 'customer'), offering: required(input.offering, 'offering'),
    evidence: required(input.evidence, 'evidence reference', 2048),
  }
}

function mappedReference(value: unknown, receivedAt: string, source?: Source): Reference {
  const input = fields(value, 'id kind saleId customer offering mode occurredAt evidence')
  if (input.kind !== 'crm' && input.kind !== 'settlement') throw new Error('Invalid billing reference kind')
  const occurredAt = date(input.occurredAt)
  const refMode = mode(input.mode)
  if (occurredAt > receivedAt || (source && refMode !== source.mode)) throw new Error('Invalid billing reference time or scope')
  return {
    id: required(input.id, 'reference id'), kind: input.kind, occurredAt, mode: refMode,
    saleId: input.saleId == null ? null : required(input.saleId, 'saleId', 1024),
    ...(input.customer === undefined ? {} : { customer: required(input.customer, 'customer') }),
    ...(input.offering === undefined ? {} : { offering: required(input.offering, 'offering') }),
    evidence: required(input.evidence, 'evidence reference', 2048),
  }
}

// Restate mapped amounts recorded in error. Commission follows by difference on
// the next commission.reconcile, so posted entries stay and settled money is seen.
function correct(book: Book, current: State, rows: unknown[], ctx: Context) {
  const visible = new Set(book.facts.map(fact => fact.id))
  const correctedAt = date(ctx.now)
  const actor = required(ctx.actor, 'operator email', 320)
  let mapped = current.mapped
  const ids = new Set<string>()
  for (const value of rows) {
    const input = fields(value, 'id cents reason evidence')
    const id = required(input.id, 'Fact id', 1024)
    const cents = money(input.cents)
    if (cents === undefined) throw new Error('Invalid corrected amount')
    const reason = required(input.reason, 'correction reason', 512)
    const evidence = required(input.evidence, 'evidence reference', 2048)
    if (ids.has(id)) throw new Error('Correct each fact once per call')
    if (!mapped.some(row => row.fact.id === id)) {
      throw new Error('Only a fact recorded with source.reconcile can be corrected')
    }
    ids.add(id)
    mapped = mapped.map(row => row.fact.id !== id || row.fact.cents === cents ? row : {
      ...row, fact: { ...row.fact, cents },
      corrections: [...row.corrections ?? [], { fromCents: row.fact.cents, cents, reason, evidence, actor, correctedAt }],
    })
  }
  const next = { ...current, mapped }
  const result = project(book, next)
  if (result.discrepancies.some(row => ids.has(row.id) && row.reason === 'fact_identity_conflict')) {
    throw new Error('Another billing record holds this fact. Correct it at that source')
  }
  const kept = new Set(result.facts.map(fact => fact.id))
  if ([...visible].some(id => !kept.has(id))) {
    throw new Error('An adjustment would exceed its sale. Correct the refund or dispute in the same call')
  }
  const changed = mapped.filter((row, i) => row !== current.mapped[i])
  return { next, facts: result.facts, corrected: new Set(changed.map(row => row.fact.id)).size }
}

// Things a valid record can still get wrong. They inform the agent and block nothing.
function notices(book: Book, added: Fact[]) {
  const offerings = [...new Set(book.terms.map(terms => terms.offering))]
  const sales = book.facts.filter(fact => fact.kind === 'sale' && fact.cents > 0)
  return added.filter(fact => fact.kind === 'sale').flatMap(sale => {
    const near = sameDaySales(sales, sale), claims = nearClaims(book, sale)
    return [
      ...(claims.length ? [{ factId: sale.id, code: 'claim_written_differently', nearClaims: claims, next: nearNext }] : []),
      ...(near.length ? [{ factId: sale.id, code: 'possible_duplicate', saleIds: near.map(other => other.id),
        next: 'This customer has another sale within a day. If both are one payment, withdraw this one with data.corrections at 0 cents before commission.reconcile. Separate payments need no action.' }] : []),
      ...(offerings.length && !offerings.includes(sale.offering) ? [{ factId: sale.id, code: 'offering_without_terms', offerings,
        next: 'No published terms name this offering, so it earns nothing. If the payment belongs to a listed offering, withdraw this sale and record it under a new id with that offering. Otherwise no action is needed.' }] : []),
    ]
  })
}

function reconcile(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  const data = fields(input, 'sourceId facts references corrections')
  const correcting = data.corrections === undefined ? undefined
    : correct(book, state(book), batch(data.corrections), ctx)
  const current = correcting?.next ?? state(book)
  const sourceId = data.sourceId === undefined ? null : required(data.sourceId, 'sourceId')
  const source = current.sources.find(row => row.sourceId === sourceId)
  if (sourceId !== null && source?.provider !== 'mapped') throw new Error('Configured mapped source required')
  const receivedAt = date(ctx.now)
  const authority = { sourceId, receivedAt, actor: required(ctx.actor, 'operator email', 320) }
  const facts = batch(data.facts === undefined && correcting ? [] : data.facts).map(value => mappedFact(value, receivedAt, source))
  const references = batch(data.references === undefined ? [] : data.references).map(value => mappedReference(value, receivedAt, source))
  const known = new Map(current.mapped.map(row => [row.fact.id, row.fact]))
  for (const fact of correcting?.facts ?? book.facts) known.set(fact.id, fact)
  const imports = new Map(current.mapped.filter(row => row.sourceId === sourceId).map(row => [row.fact.id, row.fact]))
  const additions: Mapped[] = []
  for (const fact of facts) {
    const previous = known.get(fact.id)
    const imported = imports.get(fact.id)
    if ((previous && !sameFact(previous, fact)) ||
        (imported && (!sameFact(imported, fact) || imported.evidence !== fact.evidence))) {
      throw new Error('Conflicting billing fact id. It is already recorded with other values. ' +
        'Send only its id, right cents, reason and evidence in data.corrections, or 0 cents to withdraw it')
    }
    known.set(fact.id, fact)
    if (!imported) {
      additions.push({ ...authority, fact })
      imports.set(fact.id, fact)
    }
  }

  const identity = (ref: Reference) => key(ref.kind, ref.mode, ref.id)
  const linked = new Map(current.references.filter(row => row.sourceId === sourceId)
    .map(row => [identity(row.reference), row.reference]))
  const newReferences: LinkedReference[] = []
  for (const reference of references) {
    const id = identity(reference)
    const previous = linked.get(id)
    if (previous && JSON.stringify(previous) !== JSON.stringify(reference)) throw new Error('Conflicting billing reference id')
    if (!previous) {
      newReferences.push({ ...authority, reference })
      linked.set(id, reference)
    }
  }

  if (additions.length || newReferences.length || correcting?.corrected) {
    save(book, { ...current, mapped: [...current.mapped, ...additions], references: [...current.references, ...newReferences] })
  }
  const visible = new Set(book.facts.map(fact => fact.id))
  const checks = notices(book, additions.map(row => row.fact))
  return {
    added: additions.length, referencesAdded: newReferences.length,
    ...(correcting && { corrected: correcting.corrected }),
    ...(checks.length && { notices: checks }),
    pendingFactIds: [...new Set(facts.map(fact => fact.id).filter(id => !visible.has(id)))],
  }
}

function inspect(book: Book, input: Data, ctx: Context) {
  requireOperator(ctx)
  const data = fields(input, 'sourceId from to offset limit expectedEventIds')
  const current = state(book)
  const sourceId = data.sourceId === undefined ? undefined : required(data.sourceId, 'sourceId')
  const source = current.sources.find(row => row.sourceId === sourceId)
  if (sourceId !== undefined && !source) throw new Error('Unknown billing source')
  const from = data.from === undefined ? undefined : date(data.from)
  const to = data.to === undefined ? undefined : date(data.to)
  const offset = money(data.offset === undefined ? 0 : data.offset)
  const limit = money(data.limit === undefined ? 50 : data.limit)
  if (from && to && from >= to) throw new Error('from must be before to')
  if (offset === undefined || !limit || limit > 200) throw new Error('offset starts at 0 and limit is 1 to 200. Use offset for the next page')
  const inScope = (row: { sourceId: string | null }) => sourceId === undefined || row.sourceId === sourceId
  const inPeriod = (at: string) => (!from || at >= from) && (!to || at < to)
  const page = <T>(rows: T[]) => ({ total: rows.length, items: rows.slice(offset, offset + limit) })
  const result = project(book, current)
  const stripe = current.stripe.filter(inScope)
  const mapped = current.mapped.filter(inScope)
  const references = current.references.filter(inScope)
  const sort = (a: { occurredAt: string }, b: { occurredAt: string }) => b.occurredAt.localeCompare(a.occurredAt)
  const expected = data.expectedEventIds === undefined ? undefined
    : new Set(batch(data.expectedEventIds).map(id => required(id, 'expected Stripe event id')))
  if (expected && source?.provider !== 'stripe') throw new Error('Expected event ids require a Stripe source')
  const received = new Set(stripe.filter(row => !row.conflict).map(row => row.id))
  const lastAt = new Map<string | null, string>()
  for (const row of [...stripe, ...mapped, ...references]) {
    if (row.receivedAt > (lastAt.get(row.sourceId) ?? '')) lastAt.set(row.sourceId, row.receivedAt)
  }
  // The accepted amounts behind commission, credited or not, to match against billing.
  // Two sources can confirm the same ID with different references. Compare
  // only the selected source's own receipts when inspecting a mapped source.
  const scoped = source?.provider === 'mapped' ? new Map(mapped.map(row => [row.fact.id, row.fact])) : undefined
  const refunds: Fact[] = []
  const totals = new Map<string, { mode: Fact['mode']; kind: Fact['kind']; count: number; cents: number }>()
  for (const fact of result.facts) {
    if (!fact.cents || !inPeriod(date(fact.occurredAt)) ||
        (sourceId !== undefined && !result.origins.get(fact.id)?.includes(sourceId))) continue
    if (fact.kind === 'refund') {
      const receipt = scoped?.get(fact.id)
      if (!scoped) refunds.push(fact)
      else if (receipt && sameFact(fact, receipt)) refunds.push(receipt)
    }
    const id = key(fact.mode, fact.kind)
    const total = totals.get(id) ?? { mode: fact.mode, kind: fact.kind, count: 0, cents: 0 }
    totals.set(id, { ...total, count: total.count + 1, cents: total.cents + fact.cents })
  }
  return {
    totals: [...totals.values()],
    ...refundNotices(refunds, offset, limit),
    sources: page(current.sources.filter(inScope).map(row => ({ ...row, lastReceivedAt: lastAt.get(row.sourceId) ?? null }))),
    mappedLastReceivedAt: lastAt.get(null) ?? null,
    stripeReceipts: page(stripe.filter(row => inPeriod(row.occurredAt)).sort(sort).map(row => ({
      ...row, saleIds: [...(result.links.get(key(row.sourceId, row.id)) ?? [])].sort(),
    }))),
    mappedReceipts: page(mapped.filter(row => inPeriod(row.fact.occurredAt)).sort((a, b) => sort(a.fact, b.fact))),
    references: page(references.filter(row => inPeriod(row.reference.occurredAt))
      .sort((a, b) => sort(a.reference, b.reference))),
    discrepancies: page(result.discrepancies.filter(inScope).sort((a, b) =>
      order(a.sourceId ?? '', b.sourceId ?? '') || order(a.id, b.id) || order(a.reason, b.reason))),
    possibleDuplicates: page(deliveredBeside(book).filter(row => sourceId === undefined || result.origins.get(row.factId)?.includes(sourceId))),
    webhookFailures: page(current.failures.filter(inScope)),
    coverage: expected ? { status: 'manifest_checked', missingEventIds: [...expected].filter(id => !received.has(id)) }
      : { status: 'unknown' },
  }
}

export const commands: Commands = {
  'source.inspect': inspect,
  'source.configure': configure,
  'source.reconcile': reconcile,
}

export function stripeSource(book: Book, sourceId: string): (Source & StripeScope) | undefined {
  return state(book).sources.find((source): source is Source & StripeScope =>
    source.provider === 'stripe' && source.sourceId === sourceId)
}

/** Check a signed delivery without changing the book or returning provider payloads. */
export async function verifyStripeWebhook(book: Book, request: StripeWebhook) {
  const source = stripeSource(book, request.sourceId)
  if (!source) return { ok: false as const, reason: 'unknown_stripe_source' }
  const result = await verify(source, request)
  if (!result.ok) return result
  const { id, type, objectId, occurredAt } = result.event
  return { ok: true as const, id, type, objectId, occurredAt }
}

/** Verify and reconcile one delivery. The caller supplies transport scope and persistence. */
export async function ingestStripeWebhook(book: Book, request: StripeWebhook) {
  const source = stripeSource(book, request.sourceId)
  if (!source) return { ok: false as const, reason: 'unknown_stripe_source' }
  const now = utc(request.now)
  if (!now) return { ok: false as const, reason: 'invalid_webhook_input' }
  const result = await verify(source, request)
  const current = state(book)
  if (!result.ok) {
    const previous = current.failures.find(row => row.sourceId === source.sourceId && row.reason === result.reason)
    const failure = {
      sourceId: source.sourceId, reason: result.reason, count: (previous?.count ?? 0) + 1,
      lastAt: previous && previous.lastAt > now ? previous.lastAt : now,
    }
    const failures = [...current.failures.filter(row => row !== previous), failure]
    book.extra.billing = [{ ...current, failures }]
    return result
  }

  const { id, type, objectId, occurredAt } = result.event
  const observations = observe(result.event)
  const previous = current.stripe.find(row => row.id === id && row.sourceId === source.sourceId)
  if (previous?.conflict) return { ok: false as const, reason: 'event_id_conflict', id }
  if (previous) {
    if (previous.type === type && previous.objectId === objectId && previous.occurredAt === occurredAt &&
        JSON.stringify(previous.observations) === JSON.stringify(observations)) {
      return { ok: true as const, id, duplicate: true }
    }
    const withdrawn = previous.observations.flatMap(row => row.kind === 'refund' || row.kind === 'dispute' ? [row] : [])
    const conflict: StripeReceipt = { ...previous, observations: [], lineRead: undefined, conflict: true, ...(withdrawn.length && { withdrawn }) }
    save(book, { ...current, stripe: current.stripe.map(row => row === previous ? conflict : row) })
    return { ok: false as const, reason: 'event_id_conflict', id }
  }

  const receipt: StripeReceipt = { id, type, objectId, occurredAt, sourceId: source.sourceId, receivedAt: now, observations }
  save(book, { ...current, stripe: [...current.stripe, receipt] })
  return { ok: true as const, id, duplicate: false }
}

/** Attach an authenticated provider read to an already verified collection snapshot. */
export function recordStripeLineRead(book: Book, input: Data) {
  const data = fields(input, 'sourceId eventId account mode objectId observedAt lines')
  const source = stripeSource(book, required(data.sourceId, 'sourceId'))
  if (!source || data.account !== source.account || data.mode !== source.mode) {
    throw new Error('Stripe line read scope mismatch')
  }
  const current = state(book)
  const eventId = required(data.eventId, 'Stripe event id')
  const receipt = current.stripe.find(row => row.id === eventId && row.sourceId === source.sourceId)
  if (!receipt || receipt.conflict || receipt.objectId !== data.objectId) throw new Error('Matching Stripe receipt required')
  const invoice = receipt.type === 'invoice.paid' || receipt.type === 'invoice.payment_succeeded'
  const checkout = receipt.type === 'checkout.session.completed' || receipt.type === 'checkout.session.async_payment_succeeded'
  const collection = receipt.observations.find(row => row.kind === 'collection')
  if ((!invoice && !checkout) || collection?.kind !== 'collection' || collection.lines !== null) {
    throw new Error('Stripe receipt does not require a line read')
  }
  const observedAt = date(data.observedAt)
  const lines = allocation(data.lines, collection.gross, invoice)
  if (!lines || observedAt < receipt.occurredAt) throw new Error('Invalid complete Stripe line evidence')
  if (receipt.lineRead) {
    if (JSON.stringify(receipt.lineRead.lines) !== JSON.stringify(lines)) throw new Error('Conflicting Stripe line read')
    return { ok: true, id: eventId, duplicate: true }
  }
  const updated = { ...receipt, lineRead: { lines, observedAt } }
  save(book, { ...current, stripe: current.stripe.map(row => row === receipt ? updated : row) })
  return { ok: true, id: eventId, duplicate: false }
}
