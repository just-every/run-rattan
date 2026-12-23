import type { Data } from '../model.ts'
import { money, record, text, timestamp } from './input.ts'
import type { VerifiedEvent } from './webhook.ts'

type Links = { payment?: string; invoice?: string; charge?: string }
type Allocation = { priceId: string; net: number; total: number; tax: number; lineId?: string }
export type Observation = Links & (
  | { kind: 'issue'; reason: string }
  | { kind: 'collection'; customer: string; gross: number; lines: Allocation[] | null; at: string; rank: number }
  | { kind: 'payment'; gross: number; at: string; rank: number }
  | { kind: 'refund' | 'dispute'; id: string; gross: number; status: string; at: string }
  | { kind: 'refund-total'; gross: number }
)

export type StripeReceipt = {
  sourceId: string
  id: string
  type: string
  objectId: string
  occurredAt: string
  receivedAt: string
  observations: Observation[]
  conflict?: true
  /** What a conflicting delivery had said about money going back, before it stopped counting. */
  withdrawn?: Extract<Observation, { kind: 'refund' | 'dispute' }>[]
  lineRead?: { lines: Allocation[]; observedAt: string }
}

function id(value: unknown): string | undefined {
  return text(value) ?? text(record(value)?.id)
}

function issue(reason: string, links?: Links): Observation {
  return { ...links, kind: 'issue', reason }
}

function complete(value: unknown): unknown[] | undefined {
  const list = record(value)
  if (list?.has_more !== false || !Array.isArray(list.data) || list.data.length > 1000 ||
      (list.total_count !== undefined && list.total_count !== list.data.length)) return
  return list.data
}

function sum(items: number[]): number | undefined {
  return money(items.reduce((total, item) => total + item, 0))
}

function breakdown(value: unknown): Data[] | undefined {
  if (value === null) return []
  if (!Array.isArray(value) || value.length > 1000) return
  const items: Data[] = []
  for (const row of value) {
    const item = record(row)
    if (!item || money(item.amount) === undefined) return
    items.push(item)
  }
  return items
}

export function allocation(lines: unknown, gross: number, invoice: boolean): Allocation[] | undefined {
  const rows = complete(lines)
  if (!rows?.length) return
  const totals: number[] = []
  const result: Allocation[] = []
  for (const row of rows) {
    const line = record(row)
    if (!line || (line.currency !== undefined && line.currency !== 'usd')) return
    const pricing = record(line.pricing)
    const priceId = pricing?.type === 'price_details' ? id(record(pricing.price_details)?.price) : id(line.price)
    if (!priceId) return

    let total: number | undefined
    let tax: number | undefined
    if (invoice) {
      const discounts = breakdown(line.discount_amounts)
      const taxes = breakdown(line.taxes === undefined ? line.tax_amounts : line.taxes)
      const credits = breakdown(line.pretax_credit_amounts ?? null)
      const amount = money(line.amount)
      if (!discounts || !taxes || !credits || amount === undefined ||
          credits.some(credit => credit.type !== 'discount')) return
      const discount = sum(discounts.map(entry => Number(entry.amount)))
      const exclusive = sum(taxes.filter(entry => entry.inclusive === false || entry.tax_behavior === 'exclusive')
        .map(entry => Number(entry.amount)))
      if (discount === undefined || exclusive === undefined ||
          taxes.some(entry => typeof entry.inclusive !== 'boolean' &&
            entry.tax_behavior !== 'exclusive' && entry.tax_behavior !== 'inclusive')) return
      total = money(amount - discount + exclusive)
      tax = sum(taxes.map(entry => Number(entry.amount)))
    } else {
      total = money(line.amount_total)
      tax = money(line.amount_tax)
    }
    if (total === undefined || tax === undefined || tax > total) return
    totals.push(total)
    const lineId = text(line.id)
    result.push({ priceId, total, tax, net: total - tax, ...(lineId ? { lineId } : {}) })
  }
  if (sum(totals) === gross) {
    return result.sort((a, b) => a.priceId.localeCompare(b.priceId) ||
      (a.lineId ?? '').localeCompare(b.lineId ?? '') || a.total - b.total || a.tax - b.tax)
  }
}

function missingLines(value: unknown): boolean {
  return value == null || record(value)?.has_more === true
}

function paidAt(object: Data, event: VerifiedEvent): string | undefined {
  const at = timestamp(record(object.status_transitions)?.paid_at)
  if (at && at <= event.occurredAt) return at
}

function invoicePayment(object: Data, event: VerifiedEvent): Observation {
  const invoice = id(object.invoice)
  const detail = record(object.payment)
  const payment = detail?.type === 'payment_intent' ? id(detail.payment_intent) : undefined
  const gross = money(object.amount_paid)
  const at = paidAt(object, event)
  if (!invoice || !payment || object.status !== 'paid' || !gross || !at || object.currency !== 'usd') {
    return issue('unsupported_invoice_payment', { invoice, payment })
  }
  return { kind: 'payment', invoice, payment, gross, at, rank: 0 }
}

function invoice(object: Data, event: VerifiedEvent): Observation[] {
  const links = { invoice: id(object.id), payment: id(object.payment_intent), charge: id(object.charge) }
  if (object.paid_out_of_band === true ||
      (object.amount_paid_off_stripe !== undefined && object.amount_paid_off_stripe !== 0)) {
    return [issue('external_payment_evidence_required', links)]
  }
  if (object.status !== 'paid') return [issue('collection_pending', links)]
  if (object.currency !== 'usd') return [issue('unsupported_currency', links)]
  const gross = money(object.amount_paid)
  if (gross === 0) return [issue('no_collected_amount', links)]
  if (!gross || object.total !== gross || object.amount_due !== gross ||
      ['pre_payment_credit_notes_amount', 'post_payment_credit_notes_amount', 'amount_overpaid']
        .some(field => object[field] !== undefined && object[field] !== 0)) {
    return [issue('unsupported_invoice_balance', links)]
  }
  const at = paidAt(object, event)
  const customer = id(object.customer)
  const lines = allocation(object.lines, gross, true) ?? null
  const observations: Observation[] = []
  if (object.payments != null) {
    const payments = complete(object.payments)
    if (!payments) return [issue('incomplete_invoice_payments', links)]
    const rows = payments.filter(row => record(row)?.status === 'paid')
    if (rows.length > 1 || payments.some(row => !record(row))) {
      return [issue('multiple_invoice_payments', links)]
    }
    if (rows.length === 1) observations.push(invoicePayment(record(rows[0])!, event))
  }
  if (at && customer && (lines || missingLines(object.lines))) {
    observations.push({ ...links, kind: 'collection', customer, gross, lines, at, rank: 2 })
  } else {
    observations.push(issue('invoice_allocation_required', links))
  }
  return observations
}

function adjustment(object: Data, event: VerifiedEvent, kind: 'refund' | 'dispute', charge?: string): Observation {
  const links = { payment: id(object.payment_intent), charge: id(object.charge) ?? charge }
  const reference = id(object.id)
  const gross = money(object.amount)
  const at = timestamp(object.created)
  const status = text(object.status)
  if (!reference || !gross || !at || at > event.occurredAt || object.currency !== 'usd' || !status) {
    return issue('unsupported_adjustment', links)
  }
  return { ...links, kind, id: reference, gross, status, at }
}

export function observe(event: VerifiedEvent): Observation[] {
  const object = event.object
  const payment = id(object.payment_intent)
  const invoiceId = id(object.invoice)
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed': {
      if (object.object !== 'checkout.session') break
      const links = { payment, invoice: invoiceId }
      if (event.type === 'checkout.session.async_payment_failed') return [issue('payment_failed', links)]
      if (object.payment_status === 'unpaid') return [issue('collection_pending', links)]
      const gross = money(object.amount_total)
      if (gross === 0 || object.payment_status === 'no_payment_required') return [issue('no_collected_amount', links)]
      if (object.currency !== 'usd') return [issue('unsupported_currency', links)]
      const customer = id(object.customer)
      const lines = gross ? allocation(object.line_items, gross, false) ?? null : null
      if (object.payment_status !== 'paid' || (object.status !== undefined && object.status !== 'complete') ||
          !gross || !customer || (!lines && !missingLines(object.line_items))) {
        return [issue('checkout_allocation_required', links)]
      }
      return [{ ...links, kind: 'collection', customer, gross, lines, at: event.occurredAt, rank: 3 }]
    }
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
      if (object.object === 'invoice') return invoice(object, event)
      break
    case 'invoice.payment_failed':
      if (object.object === 'invoice') return [issue('payment_failed', { invoice: event.objectId, payment })]
      break
    case 'invoice_payment.paid': {
      if (object.object !== 'invoice_payment') break
      const observation = invoicePayment(object, event)
      const expanded = record(object.invoice)
      return observation.kind === 'payment' && expanded?.object === 'invoice'
        ? [observation, ...invoice(expanded, event)] : [observation]
    }
    case 'payment_intent.succeeded': {
      if (object.object !== 'payment_intent') break
      const links = { payment: event.objectId, invoice: invoiceId, charge: id(object.latest_charge) }
      const gross = money(object.amount_received)
      if (object.status !== 'succeeded' || !gross || object.currency !== 'usd') {
        return [issue('unsupported_payment_intent', links)]
      }
      return [{ ...links, kind: 'payment', gross, at: event.occurredAt, rank: 1 }]
    }
    case 'charge.succeeded':
    case 'charge.captured': {
      if (object.object !== 'charge') break
      const links = { payment, invoice: invoiceId, charge: event.objectId }
      const gross = money(object.amount_captured)
      if (!payment || object.captured !== true || object.paid !== true || !gross || object.currency !== 'usd') {
        return [issue('unsupported_charge_collection', links)]
      }
      return [{ ...links, kind: 'payment', gross, at: event.occurredAt, rank: 4 }]
    }
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed':
    case 'charge.refund.updated':
      if (object.object === 'refund') return [adjustment(object, event, 'refund')]
      break
    case 'charge.refunded': {
      if (object.object !== 'charge') break
      const links = { payment, charge: event.objectId }
      const gross = money(object.amount_refunded)
      if (!gross || object.currency !== 'usd') return [issue('unsupported_refund_total', links)]
      const observations: Observation[] = [{ ...links, kind: 'refund-total', gross }]
      // Older Stripe versions may include a snapshot of individual refunds.
      for (const row of complete(object.refunds) ?? []) {
        const refund = record(row)
        if (refund?.object !== 'refund') continue
        if ((refund.charge != null && id(refund.charge) !== event.objectId) ||
            (refund.payment_intent != null && payment && id(refund.payment_intent) !== payment) ||
            (refund.livemode !== undefined && refund.livemode !== object.livemode)) {
          observations.push(issue('conflicting_embedded_refund', links))
        } else {
          observations.push(adjustment(refund, event, 'refund', event.objectId))
        }
      }
      return observations
    }
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.closed':
    case 'charge.dispute.funds_withdrawn':
    case 'charge.dispute.funds_reinstated':
      if (object.object === 'dispute') return [adjustment(object, event, 'dispute')]
      break
    default:
      return [issue('unsupported_event_type')]
  }
  return [issue('unexpected_stripe_object')]
}
