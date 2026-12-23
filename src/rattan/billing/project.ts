import type { Fact } from '../model.ts'
import { key } from './input.ts'
import type { Observation, StripeReceipt } from './stripe.ts'
import type { StripeScope } from './webhook.ts'

export type Discrepancy = {
  sourceId: string | null
  id: string
  reason: string
  saleId?: string
}

/** Money the provider says went back or is contested, with no amount this book can count yet. */
export type Uncounted = {
  id: string
  kind: 'refund' | 'dispute'
  /** Names the same payment can have on file, the provider's own sale first. */
  saleIds: string[]
  /** A record under any of these ids settles it. */
  settledBy: string[]
}

type Observed<T extends Observation = Observation> = { receipt: StripeReceipt; observation: T }
type Adjustment = Extract<Observation, { kind: 'refund' | 'dispute' }>
type Collection = Extract<Observation, { kind: 'collection' }>
type Economics = { customer: string; offering: string | null; cents: number; gross: number }

function add<K, V>(map: Map<K, V[]>, id: K, value: V): void {
  const list = map.get(id)
  if (list) list.push(value)
  else map.set(id, [value])
}

function scopeId(scope: StripeScope, kind: string, id: string): string {
  return 'stripe:' + key(scope.account, scope.mode, kind, id)
}

export function projectStripe(scope: StripeScope, receipts: StripeReceipt[]) {
  const facts: Fact[] = []
  const discrepancies: Discrepancy[] = []
  const links = new Map<string, Set<string>>()
  const flag = (id: string, reason: string, saleId?: string) => {
    discrepancies.push({ sourceId: scope.sourceId, id, reason, ...(saleId ? { saleId } : {}) })
  }

  const uncounted: Uncounted[] = []
  const withdrawn: Observed<Adjustment>[] = []
  const rows: Observed[] = []
  const aliases = new Map<string, Set<string>>()
  const aliasKeys = (o: Observation) => [
    ...(o.invoice ? [key('invoice', o.invoice)] : []),
    ...(o.charge ? [key('charge', o.charge)] : []),
  ]
  for (const receipt of receipts) {
    if (receipt.conflict) {
      flag(receipt.id, 'event_id_conflict')
      for (const observation of receipt.withdrawn ?? []) withdrawn.push({ receipt, observation })
      continue
    }
    for (const observation of receipt.observations) {
      rows.push({ receipt, observation })
      if (observation.kind === 'issue' || !observation.payment) continue
      for (const ref of aliasKeys(observation)) {
        const known = aliases.get(ref) ?? new Set<string>()
        known.add(observation.payment)
        aliases.set(ref, known)
      }
    }
  }

  function candidates(observation: Observation): Set<string> {
    const found = new Set<string>()
    if (observation.payment) found.add(observation.payment)
    for (const ref of aliasKeys(observation)) {
      for (const payment of aliases.get(ref) ?? []) found.add(payment)
    }
    return found
  }

  // A company that carried a payment itself filed it under the payment's own id.
  const uncount = (id: string, kind: Uncounted['kind'], sources: Observation[], ...settledBy: string[]) => {
    const saleIds = new Set(sources.flatMap(row => [...candidates(row)]).map(payment => scopeId(scope, 'payment', payment)))
    for (const { payment, charge, invoice } of sources) for (const own of [payment, charge, invoice]) if (own) saleIds.add(own)
    uncounted.push({ id, kind, saleIds: [...saleIds], settledBy: [id, ...settledBy] })
  }

  const collections = new Map<string, Observed<Collection>[]>()
  const confirmations = new Map<string, Extract<Observation, { kind: 'payment' }>[]>()
  const adjustments = new Map<string, Observed<Adjustment>[]>()
  const refundTotals: { receipt: StripeReceipt; observation: Observation; charge: string; gross: number }[] = []
  for (const { receipt, observation } of rows) {
    const possible = candidates(observation)
    const payment = possible.size === 1 ? possible.values().next().value : undefined
    const saleId = payment ? scopeId(scope, 'payment', payment) : undefined
    if (saleId) {
      const known = links.get(receipt.id) ?? new Set<string>()
      known.add(saleId)
      links.set(receipt.id, known)
    }
    switch (observation.kind) {
      case 'issue':
        if (!['collection_pending', 'no_collected_amount', 'payment_failed'].includes(observation.reason)) {
          flag(receipt.id, observation.reason, saleId)
        }
        break
      case 'payment':
        if (payment) add(confirmations, payment, observation)
        else flag(receipt.id, 'conflicting_payment_reference')
        break
      case 'collection':
        if (payment) add(collections, payment, { receipt, observation })
        else flag(receipt.id, possible.size ? 'conflicting_payment_reference' : 'payment_reference_required')
        break
      case 'refund':
      case 'dispute':
        add(adjustments, key(observation.kind, observation.id), { receipt, observation })
        break
      case 'refund-total':
        if (observation.charge) refundTotals.push({ receipt, observation, charge: observation.charge, gross: observation.gross })
        break
    }
  }

  const prices = new Map(scope.prices.map(price => [price.priceId, price.offering]))
  const sales = new Map<string, { fact: Fact; gross: number }>()
  for (const [payment, allocations] of collections) {
    const saleId = scopeId(scope, 'payment', payment)
    const amounts = confirmations.get(payment) ?? []
    const results: Economics[] = []
    const times = amounts.map(({ rank, at }) => ({ rank, at }))
    for (const { receipt, observation } of allocations) {
      const lines = observation.lines ?? receipt.lineRead?.lines
      if (!lines) {
        flag(receipt.id, 'complete_line_allocation_required', saleId)
        continue
      }
      const offerings = new Set<string>()
      let cents = 0
      let unknown = false
      for (const line of lines) {
        const offering = prices.get(line.priceId)
        if (offering === undefined && line.net > 0) unknown = true
        if (offering && line.net > 0) {
          offerings.add(offering)
          cents += line.net
        }
      }
      if (unknown || offerings.size > 1) {
        flag(receipt.id, unknown ? 'unmapped_price' : 'multiple_eligible_offerings', saleId)
        continue
      }
      const offering = offerings.values().next().value ?? null
      results.push({ customer: observation.customer, offering, cents, gross: observation.gross })
      times.push({ rank: observation.rank, at: observation.at })
    }
    const allocation = results[0]
    if (!allocation) continue
    if (results.some(row => row.customer !== allocation.customer || row.offering !== allocation.offering ||
        row.cents !== allocation.cents || row.gross !== allocation.gross) ||
        allocations.some(({ observation }) =>
          observation.gross !== allocation.gross || observation.customer !== allocation.customer) ||
        amounts.some(payment => payment.gross !== allocation.gross)) {
      flag(saleId, 'conflicting_collection', saleId)
      continue
    }
    if (!allocation.offering || allocation.cents === 0) continue
    times.sort((a, b) => a.rank - b.rank || a.at.localeCompare(b.at))
    const fact: Fact = {
      id: saleId, saleId, customer: allocation.customer, offering: allocation.offering,
      occurredAt: times[0].at, kind: 'sale', cents: allocation.cents, evidence: saleId, mode: scope.mode,
    }
    facts.push(fact)
    sales.set(payment, { fact, gross: allocation.gross })
  }
  for (const payment of confirmations.keys()) {
    if (!collections.has(payment)) {
      const id = scopeId(scope, 'payment', payment)
      flag(id, 'eligible_collection_allocation_required', id)
    }
  }

  const eligibleRefunds = new Map<string, Fact[]>()
  const refundGross = new Map<string, number>()
  const refundsByCharge = new Map<string, number>()
  for (const observations of adjustments.values()) {
    const first = observations[0].observation
    const statuses = new Set(observations.map(row => row.observation.status))
    const refund = first.kind === 'refund'
    const ref = scopeId(scope, first.kind, first.id)
    const successful = statuses.has('succeeded')
    const won = statuses.has('won')
    const lost = statuses.has('lost')
    const active = statuses.has('needs_response') || statuses.has('under_review') || won || lost
    if ((refund && [...statuses].some(status => !['succeeded', 'pending', 'requires_action', 'failed', 'canceled'].includes(status))) ||
        (!refund && [...statuses].some(status => !['needs_response', 'under_review', 'won', 'lost',
          'warning_needs_response', 'warning_under_review', 'warning_closed'].includes(status)))) {
      flag(ref, 'unsupported_adjustment_status')
      continue
    }
    if ((successful && (statuses.has('failed') || statuses.has('canceled'))) || (won && lost)) {
      flag(ref, 'conflicting_adjustment_status')
      continue
    }
    if (refund ? !successful : !active) continue

    // A dispute the company won gives nothing back.
    const leaveOut = () => {
      if (refund || !won) uncount(ref, first.kind, observations.map(row => row.observation), first.id)
    }
    const related = new Set(observations.flatMap(row => [...candidates(row.observation)]))
    const charges = new Set(observations.flatMap(({ observation }) => observation.charge ? [observation.charge] : []))
    if (related.size > 1 || charges.size > 1 ||
        observations.some(row => row.observation.gross !== first.gross || row.observation.at !== first.at)) {
      flag(ref, 'conflicting_adjustment')
      leaveOut()
      continue
    }
    if (refund) {
      const charge = charges.values().next().value
      if (charge) refundsByCharge.set(charge, (refundsByCharge.get(charge) ?? 0) + first.gross)
    }
    const payment = related.values().next().value
    const sale = payment ? sales.get(payment) : undefined
    const saleId = payment ? scopeId(scope, 'payment', payment) : undefined
    if (!sale || !payment) {
      flag(ref, payment ? 'adjustment_awaiting_eligible_sale' : 'adjustment_payment_reference_required', saleId)
      leaveOut()
      continue
    }
    if (refund) refundGross.set(payment, (refundGross.get(payment) ?? 0) + first.gross)
    const full = first.gross === sale.gross
    if (first.gross > sale.gross || (!full && sale.gross !== sale.fact.cents)) {
      flag(ref, 'adjustment_allocation_required', saleId)
      leaveOut()
      continue
    }
    const base = {
      ...sale.fact, id: ref, evidence: ref, occurredAt: first.at,
      cents: full ? sale.fact.cents : first.gross,
    }
    if (refund) {
      add(eligibleRefunds, payment, { ...base, kind: 'refund' })
    } else {
      facts.push({ ...base, kind: 'dispute' })
      if (won || lost) {
        const kind = won ? 'won' : 'lost'
        const dates = observations.filter(row => row.observation.status === kind)
          .map(row => row.receipt.occurredAt).sort()
        facts.push({ ...base, id: scopeId(scope, kind, first.id), kind, occurredAt: dates[0] })
      }
    }
  }

  for (const [payment, gross] of refundGross) {
    const sale = sales.get(payment)!
    if (gross <= sale.gross) facts.push(...(eligibleRefunds.get(payment) ?? []))
    else {
      flag(sale.fact.id, 'refunds_exceed_collected_payment', sale.fact.id)
      for (const { id } of eligibleRefunds.get(payment) ?? []) uncounted.push({ id, kind: 'refund', saleIds: [sale.fact.id], settledBy: [id] })
    }
  }
  for (const { receipt, observation, charge, gross } of refundTotals) {
    if ((refundsByCharge.get(charge) ?? 0) >= gross) continue
    flag(receipt.id, 'missing_individual_refund_evidence')
    uncount(receipt.id, 'refund', [observation])
  }
  for (const { receipt, observation } of withdrawn) {
    if (!['succeeded', 'needs_response', 'under_review', 'lost'].includes(observation.status)) continue
    uncount(receipt.id, observation.kind, [observation], scopeId(scope, observation.kind, observation.id), observation.id)
  }

  return { facts, discrepancies, links, uncounted }
}
