import type { Data, Terms } from '../model.ts'
import { claimLevelProblem, heldTerms, validateLevels } from './levels.ts'
import { add, byId, integer, list, object, string } from './rows.ts'
import type { ImportedFact, Issue, Rows, Table } from './rows.ts'

export function validate(rows: Rows, cutoff: string): Issue[] {
  const issues: Issue[] = validateLevels(rows, cutoff)
  const issue = (table: Table, sourceId: string, reason: string) => issues.push({ table, sourceId, reason })
  const terms = byId(rows.terms)
  const partners = byId(rows.partners)
  const claims = byId(rows.claims)
  const facts = byId(rows.facts)
  const entries = byId(rows.entries)
  const sameTrack = (a: Terms, b: Terms) => a.programme === b.programme && a.track === b.track

  for (const row of rows.partners) {
    if (!terms.has(row.termsId)) issue('partners', row.sourceId, 'missing membership terms')
    if (row.acceptedAt > cutoff || (row.endedAt && (row.endedAt < row.acceptedAt || row.endedAt > cutoff))) {
      issue('partners', row.sourceId, 'membership dates outside snapshot')
    }
  }
  for (const row of rows.claims) {
    const partner = partners.get(row.partnerId)
    const rule = terms.get(row.termsId)
    const membership = partner && terms.get(partner.termsId)
    const level = claimLevelProblem(rows, row)
    if (!partner || !rule || !membership || !(sameTrack(membership, rule) || heldTerms(rows, partner, rule.id)) || rule.offering !== row.offering) {
      issue('claims', row.sourceId, 'missing or inconsistent claim membership or terms')
    } else if (level) {
      issue('claims', row.sourceId, level)
    } else if (row.occurredAt < rule.effectiveAt) {
      issue('claims', row.sourceId, `introduced before its terms took effect on ${rule.effectiveAt}. If the agreement also covers earlier customers, give the day its rules first applied`)
    } else if (row.occurredAt > cutoff || row.occurredAt < partner.acceptedAt || (partner.endedAt && row.occurredAt >= partner.endedAt)) {
      issue('claims', row.sourceId, 'claim outside the dates of its membership or after the cutoff')
    }
  }

  const refunds = new Map<string, number>()
  const firstSales = new Set<string>()
  const sameCredit = (a: ImportedFact, b: ImportedFact) =>
    a.customer === b.customer && a.offering === b.offering && a.claimId === b.claimId
  for (const row of rows.facts) {
    const claim = claims.get(row.claimId)
    if (!claim || claim.status !== 'approved' || row.customer !== claim.customer || row.offering !== claim.offering) {
      issue('facts', row.sourceId, 'missing or inconsistent approved customer credit')
    } else if (row.occurredAt < claim.occurredAt || row.occurredAt > cutoff) {
      issue('facts', row.sourceId, 'fact outside claim and snapshot dates')
    }
    if (row.saleType === 'first') {
      const key = JSON.stringify([row.customer, row.offering])
      if (firstSales.has(key)) issue('facts', row.sourceId, 'multiple first sales for customer and offering')
      firstSales.add(key)
    }
    if (row.originalSaleId !== undefined) {
      const first = facts.get(row.originalSaleId)
      const rule = claim && terms.get(claim.termsId)
      if (!first || !rule || first.saleType !== 'first' || !sameCredit(first, row) ||
          row.occurredAt <= first.occurredAt ||
          (Date.parse(row.occurredAt) - Date.parse(first.occurredAt)) / 86_400_000 > rule.renewalDays) {
        issue('facts', row.sourceId, 'renewal lacks matching first sale and effective renewal term')
      }
    }
    if (row.kind === 'refund') {
      const sale = facts.get(row.saleId)
      if (sale?.kind !== 'sale' || !sameCredit(sale, row) || sale.occurredAt > row.occurredAt) {
        issue('facts', row.sourceId, 'refund lacks matching earlier sale')
      } else {
        const prior = refunds.get(sale.id) ?? 0
        if (row.cents > sale.cents - prior) issue('facts', row.sourceId, 'refunds exceed collected cents')
        else refunds.set(sale.id, prior + row.cents)
      }
    }
  }

  const allocated = new Set<string>()
  const corrections = new Map<string, number>()
  for (const row of rows.entries) {
    if (!partners.has(row.partnerId) || row.occurredAt > cutoff) issue('entries', row.sourceId, 'entry outside partner or snapshot')
    const fact = row.factId === undefined ? undefined : facts.get(row.factId)
    if (row.factId !== undefined) {
      if (!fact || claims.get(fact.claimId)?.partnerId !== row.partnerId || fact.occurredAt > row.occurredAt ||
          (fact.kind === 'refund' ? row.cents >= 0 : row.cents < 0)) {
        issue('entries', row.sourceId, 'entry lacks matching revenue evidence')
      }
      if (allocated.has(row.factId)) issue('entries', row.sourceId, 'fact has multiple commission entries')
      allocated.add(row.factId)
    }
    if (row.adjustsEntryId !== undefined) {
      const original = entries.get(row.adjustsEntryId)
      if (!original || original.cents <= 0 || original.status !== row.status || original.partnerId !== row.partnerId ||
          original.occurredAt > row.occurredAt || (fact && fact.saleId !== original.factId)) {
        issue('entries', row.sourceId, 'adjustment lacks its original entry with the same partner, payment and status')
      } else {
        const prior = corrections.get(original.id) ?? 0
        if (-row.cents > original.cents - prior) issue('entries', row.sourceId, 'adjustments exceed original commission')
        else corrections.set(original.id, prior - row.cents)
      }
    }
  }
  const receipts = new Map<string, number>()
  for (const row of rows.settlements) {
    const entry = entries.get(row.entryId)
    if (!entry || entry.status === 'pending' || (entry.cents > 0 && entry.cents < row.cents) ||
        row.occurredAt < entry.occurredAt || row.occurredAt > cutoff) {
      issue('settlements', row.sourceId, 'receipt lacks matching payable entry and dates')
    } else if (row.cents < 0 || entry.cents < 0) {
      // A refund taken off this payment. It comes off once and whole.
      if (row.cents !== entry.cents || row.status !== 'settled' || entry.factId === undefined || receipts.has(entry.id)) {
        issue('settlements', row.sourceId, 'only a refund taken off a payment has negative cents. Give its own entry, status settled and exactly its cents, once')
      } else receipts.set(entry.id, row.cents)
    } else if (row.status !== 'failed') {
      const prior = receipts.get(entry.id) ?? 0
      if (row.cents > entry.cents - prior) issue('settlements', row.sourceId, 'settled and unresolved receipts exceed entry')
      else receipts.set(entry.id, prior + row.cents)
    }
  }

  const routeKeys = new Set<string>()
  for (const row of rows.routes) {
    const partner = partners.get(row.partnerId)
    const rule = terms.get(row.termsId)
    const membership = partner && terms.get(partner.termsId)
    const key = JSON.stringify([row.kind === 'checkout-code' ? 'code' : 'link', row.key])
    if (routeKeys.has(key)) issue('routes', row.sourceId, 'duplicate legacy route')
    routeKeys.add(key)
    if (!partner || !rule || !membership || !(sameTrack(membership, rule) || heldTerms(rows, partner, rule.id))) {
      issue('routes', row.sourceId, 'route lacks matching membership and terms')
    } else if (row.disposition === 'transfer' && (partner.endedAt || rule.effectiveAt > cutoff)) {
      issue('routes', row.sourceId, 'membership or terms unavailable for transfer. For a disabled partner use disposition retain with reason owner-retained')
    }
  }
  return issues
}

const periodFields = [
  'sales', 'renewals', 'refunds', 'revenueCents', 'entries', 'commissionCents', 'settlements', 'settledCents',
] as const
const balanceFields = ['dueCents', 'pendingCents', 'providerHeldCents', 'settledCents', 'unresolvedReceipts'] as const
type Period = { partnerId: string; period: string } & Record<typeof periodFields[number], number>
type Balance = { partnerId: string } & Record<typeof balanceFields[number], number>

export function summarize(rows: Rows) {
  const periods = new Map<string, Period>()
  const balances = new Map<string, Balance>()
  const claims = byId(rows.claims)
  const entries = byId(rows.entries)
  const month = (partnerId: string, at: string): Period => {
    const period = at.slice(0, 7)
    const key = JSON.stringify([partnerId, period])
    let row = periods.get(key)
    if (!row) {
      row = { partnerId, period, sales: 0, renewals: 0, refunds: 0, revenueCents: 0, entries: 0,
        commissionCents: 0, settlements: 0, settledCents: 0 }
      periods.set(key, row)
    }
    return row
  }
  for (const { id: partnerId } of rows.partners) {
    balances.set(partnerId, {
      partnerId, dueCents: 0, pendingCents: 0, providerHeldCents: 0, settledCents: 0, unresolvedReceipts: 0,
    })
  }
  for (const fact of rows.facts) {
    const p = month(claims.get(fact.claimId)!.partnerId, fact.occurredAt)
    if (fact.kind === 'refund') p.refunds++
    else if (fact.saleType === 'renewal') p.renewals++
    else p.sales++
    p.revenueCents = add(p.revenueCents, fact.kind === 'refund' ? -fact.cents : fact.cents)
  }
  for (const entry of rows.entries) {
    const p = month(entry.partnerId, entry.occurredAt)
    p.entries++
    p.commissionCents = add(p.commissionCents, entry.cents)
    const b = balances.get(entry.partnerId)!
    const bucket = entry.status === 'due' ? 'dueCents' : entry.status === 'pending' ? 'pendingCents' : 'providerHeldCents'
    b[bucket] = add(b[bucket], entry.cents)
  }
  for (const receipt of rows.settlements) {
    const entry = entries.get(receipt.entryId)!
    const b = balances.get(entry.partnerId)!
    if (receipt.status === 'settled') {
      const p = month(entry.partnerId, receipt.occurredAt)
      p.settlements++
      p.settledCents = add(p.settledCents, receipt.cents)
      b.settledCents = add(b.settledCents, receipt.cents)
      const bucket = entry.status === 'provider-held' ? 'providerHeldCents' : 'dueCents'
      b[bucket] = add(b[bucket], -receipt.cents)
    } else if (receipt.status !== 'failed') b.unresolvedReceipts++
  }
  return {
    periods: [...periods.keys()].sort().map(key => periods.get(key)!),
    balances: [...balances.keys()].sort().map(key => balances.get(key)!),
  }
}

export type Close = ReturnType<typeof summarize>
export function compare(input: Data, actual: Close) {
  const expectedPeriods = list(input.periods, 'periods').map(item => {
    const row = object(item, 'period')
    const partnerId = string(row.partnerId, 'partnerId')
    const period = string(row.period, 'period')
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('invalid period')
    return {
      partnerId, period,
      ...Object.fromEntries(periodFields.map(key => [key, integer(row[key], key,
        key === 'revenueCents' || key === 'commissionCents' ? Number.MIN_SAFE_INTEGER : 0)])),
    } as Period
  })
  const expectedBalances = list(input.balances, 'balances').map(item => {
    const row = object(item, 'balance')
    return {
      partnerId: string(row.partnerId, 'partnerId'),
      ...Object.fromEntries(balanceFields.map(key => [key, integer(row[key], key,
        key === 'dueCents' ? Number.MIN_SAFE_INTEGER : 0)])),
    } as Balance
  })
  function differences<T>(group: string, a: T[], e: T[], keyOf: (row: T) => string) {
    const observed = new Map(a.map(row => [keyOf(row), row]))
    const expected = new Map(e.map(row => [keyOf(row), row]))
    if (e.length !== expected.size) throw new Error(`duplicate ${group} controls`)
    return [...new Set([...observed.keys(), ...expected.keys()])].sort().flatMap(key => {
      const actual = observed.get(key) ?? null
      const expectedRow = expected.get(key) ?? null
      return JSON.stringify(actual) === JSON.stringify(expectedRow) ? [] : [{ group, actual, expected: expectedRow }]
    })
  }
  return [
    ...differences('period', actual.periods, expectedPeriods, row => JSON.stringify([row.partnerId, row.period])),
    ...differences('balance', actual.balances, expectedBalances, row => row.partnerId),
  ]
}
