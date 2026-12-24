import type { NearClaim } from '../../decision/near.ts'
import { namedSales } from '../../many-sales.ts'
import { earnsNothing, endingChoice } from '../../membership/ending.ts'
import type { Book, Data, Fact } from '../../model.ts'
import type { inPayouts } from '../../tracking/correction.ts'
import { byMode, count, day, listed, modeNote, partnerName, plain, recorded, saleWords, sum, usd, type Tried, type Words } from './words.ts'

const holder = (book: Book, claimId: unknown) => {
  const claim = book.claims.find(row => row.id === claimId)
  return claim ? partnerName(book, claim.partnerId) : 'nobody'
}

function outcomes({ data, result }: Tried) {
  const many = namedSales(data)
  const rows = many ? result.sales as Data[] : [result]
  const refused = many ? result.refused as { saleId: string; reason: string }[] : []
  return { ids: many ?? [String(data.saleId)], rows: new Map(rows.map(row => [row.saleId, row])),
    refused: new Map(refused.map(row => [row.saleId, row.reason])) }
}

function saleList(book: Book, ids: string[], refused: Map<string, string>, outcome: (id: string) => string) {
  const saleOf = (id: string) => {
    const fact = recorded(book).get(id)
    return fact?.kind === 'sale' ? fact : undefined
  }
  const taken = ids.flatMap(id => refused.has(id) ? [] : saleOf(id) ?? [])
  return {
    totals: [...taken.length ? byMode(taken, sales => `${count(sales.length, 'sale')}, ${usd(sum(sales))} in all`) : ['No recorded sale'],
      ...refused.size ? [`Left out, with the reason below: ${count(refused.size, 'sale')}`] : []],
    ...listed(ids.map(id => {
      const sale = saleOf(id), reason = refused.get(id)
      if (!sale) return `${plain(id)}: no payment is recorded under this ID, so nothing is credited for it`
      return saleWords(sale) + (reason === undefined ? outcome(id) : `, left out: ${plain(reason)}`)
    })),
  }
}

const resolve: Words = tried => {
  const { book, data } = tried, { ids, rows, refused } = outcomes(tried)
  const before = new Map(book.decisions.map(row => [row.saleId, row.claimId]))
  const { totals, ...list } = saleList(book, ids, refused, id => {
    const now = holder(book, rows.get(id)?.claimId), until = before.has(id) ? holder(book, before.get(id)) : undefined
    const near = rows.get(id)?.nearClaims as NearClaim[] | undefined
    // The credit says who brought the customer. A partner who left may earn nothing on it, and the owner must not read it as pay.
    const sale = recorded(book).get(id), claim = book.claims.find(row => row.id === rows.get(id)?.claimId)
    const unpaid = sale && claim && earnsNothing(endingChoice(book, claim.partnerId), sale)
    return `, credit to ${now}` + (unpaid ? ', who had left by then and earns nothing on it' : '') + (until !== undefined && until !== now ? `, until now to ${until}` : '')
      + (near ? `. Look first: ${near.map(row => `${plain(row.partnerName)} has a claim for ${plain(row.customer)}, ${plain(row.offering)}`).join(' and ')}, which may be the same customer` : '')
  })
  const act = !Object.hasOwn(data, 'claimId') ? 'Resolve referral credit under existing terms. No commission is posted yet.'
    : data.claimId === null ? 'Correct the credit for this sale. No partner earns from it.' : 'Correct which partner earns credit for this sale.'
  return { ...data.saleIds ? {} : { target: { id: String(data.saleId) } }, items: [act, ...totals], ...list }
}

const inspect: Words = tried => {
  const { book, data, after } = tried, { ids, rows, refused } = outcomes(tried)
  const { totals, ...list } = saleList(book, ids, refused, id => {
    const { status, claimId, reason } = rows.get(id) ?? {}
    return status === 'attributed' ? `, referred by ${holder(after, claimId)}`
      : `, no partner found: ${plain(reason).replaceAll('-', ' ')}`
  })
  return { ...data.saleIds ? {} : { target: { id: String(data.saleId) } }, items: [
    'Match sales to their recorded checkouts and record who referred them. No credit or reward is posted.', ...totals], ...list }
}

/** A checkout recorded with the wrong code or link. What was already listed for payment is named, because a yes does not call it back. */
const correct: Words = ({ book, data, result }) => {
  // The call trims what it is sent, so read the record it makes.
  const kept = book.extra['tracking.checkouts']?.find(row => row.saleId === result.saleId), sale = recorded(book).get(String(result.saleId))
  const link = (row: Data) => {
    const partnerId = book.extra.tracking?.find(link => link.id === row.linkId)?.partnerId
    return row.linkId ? `a link of ${partnerId ? partnerName(book, partnerId) : 'nobody here'}` : undefined
  }
  const code = (row: Data) => {
    const partnerId = book.extra.tracking?.find(link => link.code === row.code)?.partnerId
    return row.code ? `code ${plain(row.code)}${partnerId ? ` of ${partnerName(book, partnerId)}` : ', which belongs to no partner here'}` : undefined
  }
  const by = (row: Data = {}) => [code(row), link(row)].filter(Boolean).join(' and ') || 'neither a code nor a link'
  const listedFor = result.alreadyInPayouts as ReturnType<typeof inPayouts>
  return { target: { id: String(result.saleId) }, items: [
    'Correct how one sale came in. The earlier record is kept. No credit or reward changes until the credit is decided and posted again.',
    ...sale ? [saleWords(sale)] : [], `Until now: ${by(kept)}`, `From now on: ${by(result)}`, `Reason: ${plain(data.reason, 150)}`,
    ...listedFor.map(row => `Already in a payout to ${partnerName(book, row.partnerId)}: ${usd(row.cents)} for this sale in ${plain(row.batchId)}`),
    ...listedFor.length ? ['Money that went out stays out. If the credit moves, that sum comes off the later payouts of the partner who got it.',
      'The right partner’s share then waits here until that sum has come off, or the payment is recorded as failed or sent back.'] : []] }
}

const facts: Record<Fact['kind'], [string, string]> = {
  sale: ['Sale', 'sale'], refund: ['Refund', 'refund'], dispute: ['Disputed payment', 'disputed payment'],
  won: ['Dispute won', 'dispute won'], lost: ['Dispute lost', 'dispute lost'],
}
const reconcile: Words = ({ book, data, after }) => {
  const known = recorded(book), counted = recorded(after)
  // A payment sent twice, or recorded before, is saved once and must not add to the sums.
  const sent = [...new Map(((data.facts ?? []) as Fact[]).map(fact => [fact.id, fact])).values()], fresh = sent.filter(fact => !known.has(fact.id))
  const references = (data.references ?? []) as Data[]
  const corrections = (data.corrections ?? []) as { id: string; cents: number; reason: string }[]
  const corrected = corrections.map(({ id, cents, reason }) => {
    const fact = known.get(id)
    return `${cents ? 'Correct' : 'Withdraw'} ${plain(id)}${fact ? ` from ${plain(fact.customer)}, ${usd(fact.cents)}` : ''} to ${usd(cents)}. Reason: ${plain(reason)}`
  })
  const lines = sent.map(fact => `${facts[fact.kind][0]} ${plain(fact.id)}: ${usd(fact.cents)}, ${plain(fact.customer)}, ` +
    `${plain(fact.offering)}, ${day(fact.occurredAt)}${fact.kind === 'sale' ? '' : `, on sale ${plain(fact.saleId)}`}${modeNote(fact.mode)}` +
    (known.has(fact.id) ? ', already recorded' : counted.has(fact.id) ? '' : ', counts once its sale is recorded'))
  return { target: { id: plain(data.sourceId ?? 'billing') }, items: [
    'Record what billing already shows. No charge or refund is issued.',
    ...(Object.keys(facts) as Fact['kind'][]).flatMap(kind => byMode(fresh.filter(fact => fact.kind === kind), rows =>
      `${count(rows.length, facts[kind][1], kind === 'won' || kind === 'lost' ? facts[kind][1] : undefined)}, ${usd(sum(rows))} in all`)),
    ...fresh.length < sent.length ? [`Already recorded and not counted again: ${sent.length - fresh.length}`] : [],
    ...corrections.length ? [`Correct or withdraw recorded amounts: ${corrections.length}`] : [],
    ...references.length ? [`Link ${count(references.length, 'reference')} from the CRM or from settlements`] : [],
  ], ...listed([...corrected, ...lines]) }
}

/** An introduction and what is known about it. */
const claim: Words = ({ book, data }) => {
  const known = book.claims.find(row => row.id === data.claimId), customer = known?.customer ?? data.customer
  const partnerId = known?.partnerId ?? data.partnerId
  // These two decide whether anybody earns, so say that and not the words of the record.
  const act = data.exclusion === 'self_referral' ? 'This partner earns nothing on this customer, because it is the partner’s own purchase.'
    : data.exclusion ? 'No partner earns on this customer, because your company already knew it.'
      : data.reinstates ? 'This partner can earn on this customer again. The earlier decision against it is taken back.' : undefined
  if (act) return { target: { id: String(data.claimId ?? data.id) }, items: [act,
    ...partnerId === undefined ? [] : [`Partner: ${partnerName(book, partnerId)}`],
    ...customer === undefined ? [] : [`Customer: ${plain(customer)}`],
    ...known ? [`Introduced on ${day(known.occurredAt)} for ${plain(known.offering)}`] : [],
    `Evidence: ${plain(data.evidence)}`,
    'Credit already given stays until the sales are decided again.'] }
  return { target: { id: String(data.claimId ?? data.id) }, items: [
    'Record referral evidence under existing terms. No new commitment or contact.',
    ...partnerId === undefined ? [] : [`Partner: ${partnerName(book, partnerId)}`],
    ...customer === undefined ? [] : [`Customer: ${plain(customer)}`],
    ...known ? [`Introduced on ${day(known.occurredAt)} for ${plain(known.offering)}`]
      : data.occurredAt === undefined ? [] : [`Introduced on ${day(data.occurredAt)} for ${plain(data.offering)}`],
    plain(data.status ?? data.kind), plain(data.id)] }
}

export const sales: Record<string, Words> = {
  'claim.record': claim, 'claim.resolve': resolve, 'tracking.inspect': inspect, 'tracking.observe': correct, 'source.reconcile': reconcile,
}
