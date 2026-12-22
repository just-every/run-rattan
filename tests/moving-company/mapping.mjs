// The moving agent's own work: from the export files to the rows rattan.migration.preview documents.
import { cutoff, inbox } from './company.mjs'

const offering = 'quillnest'
const target = 'https://quillnest.example/'

// A list can repeat a row across pages. Keep one of each ID and refuse two versions of it.
export function read(files, name) {
  const rows = new Map()
  for (const [file, body] of Object.entries(files)) {
    if (!file.startsWith(name + '-page-')) continue
    for (const row of body.data) {
      if (rows.has(row.id) && JSON.stringify(rows.get(row.id)) !== JSON.stringify(row)) throw Error(`Two versions of ${row.id}`)
      rows.set(row.id, row)
    }
  }
  return [...rows.values()]
}

const slug = text => text.toLowerCase().replace(/[^a-z]+/g, '-')
export function mapExport(files, refunds) {
  const notBrought = []
  const terms = read(files, 'campaigns').map(row => ({
    campaign_version_id: row.id, id: slug(row.name) + '-2029', evidence: 'rewardful/campaigns/' + row.id, programme: slug(row.name), track: 'affiliate', offering,
    effectiveAt: row.created_at, windowDays: row.days_before_referrals_expire, holdDays: row.days_until_commissions_are_due,
    renewalDays: row.max_commissions === 1 ? 0 : row.max_commission_period_months * 30 + 5, rateBps: Math.round((row.commission_percent ?? 0) * 100), bounty: row.commission_amount_cents ?? 0,
    minimum: row.minimum_payout_cents, disclosure: 'I may earn a commission if you buy through my link.', precedence: 'first', bountyRefund: 'full',
  }))
  const termsOf = new Map(terms.map(row => [row.campaign_version_id, row]))
  const affiliates = read(files, 'affiliates')
  const earned = new Set(read(files, 'referrals').map(row => row.affiliate.id))
  const partners = affiliates.filter(row => {
    if (row.confirmed_at || row.links.length || earned.has(row.id)) return true
    notBrought.push({ kind: 'sign-up that never confirmed or promoted', id: row.id })
    return false
  }).map(row => {
    const name = [row.first_name, row.last_name].filter(Boolean).join(' ')
    const quiet = inbox.noContact.find(item => item.name === name)
    return { affiliate_id: row.id, id: row.id, evidence: 'rewardful/affiliates/' + row.id, name, termsId: termsOf.get(row.campaign.id).id, acceptedAt: row.created_at,
      ...(row.state === 'active' ? {} : { endedAt: cutoff }), ...(quiet ? { noContact: quiet.evidence, email: row.email } : {}) }
  })
  const termsFor = id => partners.find(row => row.id === id).termsId
  const claims = read(files, 'referrals').filter(row => {
    if (row.customer) return true
    if (row.expires_at > cutoff) notBrought.push({ kind: 'visitor without an account yet, use the click if they buy', id: row.id })
    return false
  }).map(row => ({
    referral_id: row.id, id: 'ref-' + row.id, evidence: 'rewardful/referrals/' + row.id, partnerId: row.affiliate.id, customer: row.customer.id, offering, kind: 'link',
    occurredAt: row.created_at, actor: row.affiliate.email, termsId: termsFor(row.affiliate.id), status: row.conversion_state === 'conversion' ? 'approved' : 'pending',
  }))
  const commissions = new Map(read(files, 'commissions').map(row => [row.sale.id, row]))
  const sales = read(files, 'sales').filter(row => row.charged_at <= cutoff).sort((a, b) => a.charged_at < b.charged_at ? -1 : 1)
  const facts = [], entries = [], settlements = [], first = new Map()
  for (const row of sales) {
    const commission = commissions.get(row.id), customer = row.referral.stripe_customer_id
    if (!commission) { notBrought.push({ kind: 'payment beyond the plan’s last commission', id: row.stripe_charge_id }); continue }
    const id = row.stripe_charge_id, claimId = 'ref-' + row.referral.id
    const base = { claimId, sourceMode: 'live', customer, offering }
    facts.push({ payment_event_id: row.id, id, saleId: id, kind: 'sale', evidence: 'stripe/' + id, ...base, occurredAt: row.charged_at,
      cents: row.charge_amount_cents - row.tax_amount_cents, ...(first.has(customer) ? { saleType: 'renewal', originalSaleId: first.get(customer) } : { saleType: 'first' }) })
    if (!first.has(customer)) first.set(customer, id)
    const back = refunds.filter(refund => refund.charge === id && refund.created <= cutoff)
    if (back.reduce((sum, refund) => sum + refund.amount, 0) !== row.refund_amount_cents) throw Error('Refund dates do not explain ' + id)
    for (const refund of back) facts.push({ payment_event_id: refund.id, id: refund.id, saleId: id, kind: 'refund', evidence: 'stripe/' + refund.id, ...base, occurredAt: refund.created, cents: refund.amount })
    if (commission.state === 'voided') { notBrought.push({ kind: 'voided commission', id: commission.id }); continue }
    entries.push({ commission_id: commission.id, id: 'com-' + commission.id, evidence: 'rewardful/commissions/' + commission.id, partnerId: commission.sale.affiliate.id, factId: id,
      occurredAt: row.charged_at, cents: commission.amount, status: commission.due_at <= cutoff ? 'due' : 'pending' })
  }
  for (const payout of read(files, 'payouts')) {
    if (payout.state !== 'paid') continue
    for (const item of payout.commissions) settlements.push({ payout_allocation_id: payout.id + '/' + item.id, id: 'pay-' + item.id, evidence: 'rewardful/payouts/' + payout.id,
      entryId: 'com-' + item.id, status: 'settled', occurredAt: payout.paid_at, cents: item.amount })
  }
  const live = new Set(partners.filter(row => !row.endedAt).map(row => row.id))
  const route = (row, kind, key) => ({ route_id: row.id, id: row.token, evidence: 'rewardful/' + row.id, kind, key, partnerId: row.affiliate_id, termsId: termsFor(row.affiliate_id), target,
    ...(live.has(row.affiliate_id) && !row.archived ? { disposition: 'transfer' } : { disposition: 'retain', reason: 'owner-retained' }) })
  const routes = [...read(files, 'affiliate_links').map(row => route(row, 'company-link', row.url)), ...read(files, 'affiliate_coupons').map(row => route(row, 'checkout-code', row.token))]
  return { rows: { terms, partners, claims, facts, entries, settlements, routes }, notBrought }
}
