import type { Book, Fact } from '../model.ts'

const day = 86_400_000

/** Other sales to the same customer within a day. */
export function sameDaySales(sales: Fact[], sale: Fact): Fact[] {
  return sales.filter(other => other.id !== sale.id && other.customer === sale.customer && other.mode === sale.mode &&
    Math.abs(Date.parse(other.occurredAt) - Date.parse(sale.occurredAt)) < day)
}

/** Payments the billing source delivered beside one that was recorded or moved here. One payment can arrive both ways. */
export function deliveredBeside(book: Book) {
  const billing = book.extra.billing?.[0] as { owned: string[]; mapped: { fact: Fact }[] } | undefined
  const recorded = new Set(billing?.mapped.map(row => row.fact.id))
  const delivered = new Set(billing?.owned.filter(id => !recorded.has(id)))
  if (!delivered.size) return []
  const refunded = new Map<string, number>()
  for (const fact of book.facts) if (fact.kind === 'refund') refunded.set(fact.saleId, (refunded.get(fact.saleId) ?? 0) + fact.cents)
  const customers = new Map<string, { here: Fact[]; there: Fact[] }>()
  for (const fact of book.facts) {
    if (fact.kind !== 'sale' || fact.cents <= (refunded.get(fact.id) ?? 0)) continue
    const own = customers.get(fact.customer) ?? { here: [], there: [] }
    own[delivered.has(fact.id) ? 'there' : 'here'].push(fact)
    customers.set(fact.customer, own)
  }
  return [...customers.values()].flatMap(({ here, there }) => there.flatMap(sale => {
    const saleIds = sameDaySales(here, sale).map(other => other.id)
    if (!saleIds.length) return []
    return [{ factId: sale.id, code: 'possible_duplicate', saleIds, next: 'The billing source delivered this payment. The customer has another one within a day under saleIds. ' +
      (saleIds.some(id => recorded.has(id)) ? 'If both are one payment, withdraw the one under saleIds with source.reconcile, data.corrections at 0 cents, then run commission.reconcile. '
        : 'If both are one payment, take this one off with source.reconcile: kind "refund", this saleId, its full cents and evidence that names the other. Then run commission.reconcile. ') +
      'Separate payments need no action.' }]
  }))
}

/** The same, only for sales these commission entries pay. */
export function duplicateNotices(book: Book, lines: { saleId: string; cents: number }[]) {
  const earning = new Set(lines.filter(line => line.cents > 0).map(line => line.saleId))
  const notices = earning.size ? deliveredBeside(book).filter(row => [row.factId, ...row.saleIds].some(id => earning.has(id))) : []
  return notices.length ? { notices } : {}
}

type RefundRecord = Pick<Fact, 'id' | 'saleId' | 'mode' | 'kind' | 'cents' | 'occurredAt'> & { evidence?: string }

function newestFirst(a: RefundRecord, b: RefundRecord) {
  return Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || (a.id < b.id ? -1 : Number(a.id > b.id))
}

/** Compare only current facts visible in this read. A shared reference can also
 * connect records dated days apart. Neither signal proves a duplicate. */
export function refundNotices(facts: RefundRecord[], offset = 0, limit = 10) {
  const groups = new Map<string, RefundRecord[]>()
  for (const fact of facts) {
    if (fact.kind !== 'refund' || fact.cents <= 0) continue
    const key = JSON.stringify([fact.mode, fact.saleId, fact.cents])
    const group = groups.get(key) ?? []
    group.push(fact)
    groups.set(key, group)
  }

  // One notice per sale and amount, even when many IDs match. Only adjacent
  // records need comparing by time. Never return receipt text in a notice.
  const matches = []
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort(newestFirst)
    const references = new Map<string, string>()
    const shared = new Set<string>(), near = new Set<string>()
    for (const [i, fact] of group.entries()) {
      if (fact.evidence) {
        const other = references.get(fact.evidence)
        if (other) shared.add(other).add(fact.id)
        references.set(fact.evidence, fact.id)
      }
      const previous = group[i - 1]
      if (previous && Date.parse(previous.occurredAt) - Date.parse(fact.occurredAt) < day) {
        near.add(previous.id).add(fact.id)
      }
    }
    const found = group.filter(row => shared.has(row.id) || near.has(row.id))
    if (found.length) matches.push({ found, shared, near })
  }
  if (!matches.length) return {}
  matches.sort((a, b) => newestFirst(a.found[0], b.found[0]))
  const items = matches.slice(offset, offset + limit).map(({ found, shared, near }) => {
    const { saleId, mode, cents } = found[0]
    return {
      code: 'possible_duplicate_refund', saleId, mode, centsEach: cents, refundCount: found.length,
      refunds: found.slice(0, 5).map(({ id, occurredAt }) => ({
        factId: id, occurredAt, ...(shared.has(id) && { sharedEvidence: true }), ...(near.has(id) && { within24Hours: true }),
      })),
    }
  })
  return { refundNotices: {
    total: matches.length, items,
    next: 'These refund IDs count separately but may describe one return. ' +
      'Read commission.explain by saleId for all facts, posted lines and pending changes. ' +
      'Compare the refund references, UTC times, counts and amounts with billing. Leave distinct refunds alone. ' +
      'If uncertain, change nothing. For a confirmed duplicate, withdraw only the mistaken mapped entry with source.reconcile corrections at zero cents, with reason and evidence.',
  } }
}
