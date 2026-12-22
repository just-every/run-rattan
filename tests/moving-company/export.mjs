// The export as Rewardful's API returns it. Its help centre documents no self-serve export
// (help.rewardful.com, article 2051902: data is sent on request), so these are the published
// list responses, page by page. Shapes: developers.rewardful.com/rest-api, one page per object.
//   node tests/moving-company/export.mjs <folder> writes the files.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { campaigns, company, exportedAt, financeSheet, habits, ids, inbox, plus } from './company.mjs'

const site = 'https://quillnest.example/'
const account = 'acct_1QuillnestInvented'
const newest = (a, b) => a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0

// Lists come newest first, 100 a page. overlap repeats rows across a page break, as happens when
// a record is added while someone is paging.
function pages(name, rows, overlap = 0) {
  const data = [...rows].sort(newest), files = {}, total = Math.max(1, Math.ceil(data.length / 100))
  for (let page = 1; page <= total; page++) {
    const from = (page - 1) * 100 - (page > 1 ? overlap : 0)
    files[`${name}-page-${page}.json`] = {
      pagination: { previous_page: page > 1 ? page - 1 : null, current_page: page, next_page: page < total ? page + 1 : null, count: Math.min(100, data.length - (page - 1) * 100), limit: 100, total_pages: total, total_count: data.length },
      data: data.slice(from, page * 100),
    }
  }
  return files
}

export function rewardfulExport(world = company()) {
  const make = ids(97)
  const plan = Object.fromEntries(Object.entries(campaigns).map(([key, row]) => [key, {
    id: make.uuid(), created_at: row.created, updated_at: plus(row.created, 200), name: row.name,
  }]))
  // developers.rewardful.com/rest-api/campaigns/object
  const campaignRows = Object.entries(campaigns).map(([key, row]) => ({
    ...plan[key], url: site, private: key !== 'standard', private_tokens: false,
    commission_amount_cents: row.flat ?? null, commission_amount_currency: row.flat ? 'USD' : null, minimum_payout_cents: row.minimum,
    max_commission_period_months: row.months, max_commissions: row.max, days_before_referrals_expire: row.window,
    days_until_commissions_are_due: row.due, affiliate_dashboard_text: '', custom_reward_description: '', welcome_text: '',
    customers_visible_to_affiliates: false, sale_description_visible_to_affiliates: true, parameter_type: 'query', stripe_coupon_id: null,
    default: row.default, reward_type: row.flat ? 'amount' : 'percent', commission_percent: row.percent ?? null, minimum_payout_currency: 'USD',
    visitors: 0, leads: 0, conversions: 0, affiliates: world.affiliates.filter(partner => partner.campaign === key).length,
  }))
  const counts = partner => ({ visitors: 40 + partner.token.length, leads: 0, conversions: world.accounts.filter(row => row.partner === partner).length })
  const link = (partner, row = { id: partner.link, token: partner.token }) => ({ id: row.id, url: `${site}?via=${row.token}`, token: row.token, ...counts(partner) })
  // developers.rewardful.com/rest-api/affiliate-coupons/object
  const coupon = (partner, row, archived) => ({ id: row.id, external_id: row.promo, ...(archived ? { archived: true, archived_at: '2031-06-01T00:00:00.000Z' } : {}), token: row.token, leads: 0, conversions: 0, affiliate_id: partner.id })
  // developers.rewardful.com/rest-api/affiliates/object. Empty and null both mean "not given".
  const affiliate = (partner, i = world.affiliates.indexOf(partner)) => ({
    id: partner.id, created_at: partner.created, updated_at: plus(partner.created, 90), first_name: partner.first, last_name: partner.last, email: partner.email,
    paypal_email: i % 7 === 0 ? '' : i % 3 === 0 ? null : partner.email, paypal_email_confirmed_at: null, wise_email: i % 3 === 0 ? partner.email : null, wise_email_confirmed_at: null,
    confirmed_at: i % 11 === 5 ? null : plus(partner.created, 1), receive_new_commission_notifications: partner.notify, sign_in_count: i % 11 === 5 ? 0 : i, unconfirmed_email: null,
    state: partner.state, stripe_customer_id: null, stripe_account_id: null, ...counts(partner), campaign: plan[partner.campaign],
  })
  const affiliateRows = world.affiliates.map(partner => ({ ...affiliate(partner),
    links: [link(partner), ...(partner.extraLink ? [link(partner, partner.extraLink)] : [])], coupon: partner.coupons[0] ? coupon(partner, partner.coupons[0]) : null }))

  // developers.rewardful.com/rest-api/referrals/object
  const referral = (customer, state = 'conversion') => ({
    id: customer.referral ??= make.uuid(), link: link(customer.partner), visits: 2,
    customer: state === 'visitor' ? null : { id: customer.id, name: customer.name, email: customer.email, platform: 'stripe' },
    created_at: customer.clicked, became_lead_at: state === 'visitor' ? null : plus(customer.clicked, 1),
    became_conversion_at: state === 'conversion' ? customer.payments[0].at : null, expires_at: plus(customer.clicked, campaigns[customer.partner.campaign].window),
    updated_at: plus(customer.clicked, 1), deactivated_at: null, conversion_state: state, stripe_account_id: account, stripe_customer_id: state === 'visitor' ? null : customer.id,
  })
  const by = name => world.affiliates.find(partner => partner.name === name)
  const open = [
    { partner: by('Anaïs Lefèvre'), clicked: '2031-10-21T18:02:11.000Z', id: 'cus_lead000001', name: 'Brightside Clinic', email: 'hello@brightside.example', state: 'lead' },
    { partner: by('Søren Kjær'), clicked: '2031-10-25T07:30:00.000Z', state: 'visitor' },
    { partner: by('Nora Bright'), clicked: '2029-04-02T07:30:00.000Z', state: 'visitor' },
  ]
  const referrals = [
    ...world.accounts.map(customer => ({ ...referral(customer), affiliate: affiliate(customer.partner) })),
    ...open.map(row => ({ ...referral(row, row.state), affiliate: affiliate(row.partner) })),
  ]
  // developers.rewardful.com/rest-api/sales/object. A refund is one running total with no date.
  const sale = (customer, payment) => {
    const back = payment.refunds.reduce((sum, refund) => sum + refund.cents, 0)
    return {
      id: payment.sale ??= make.uuid(), currency: 'USD', charged_at: payment.at, stripe_account_id: account, stripe_charge_id: payment.id, external_id: null,
      invoiced_at: payment.at, description: 'Quillnest subscription', created_at: plus(payment.at, 0.0001), updated_at: plus(payment.at, back ? 9 : 0.0001),
      charge_amount_cents: payment.cents + payment.tax, refund_amount_cents: back, tax_amount_cents: payment.tax, sale_amount_cents: payment.cents - back,
      referral: referral(customer),
    }
  }
  const sales = world.accounts.flatMap(customer => customer.payments.map(payment => sale(customer, payment)))
  // developers.rewardful.com/rest-api/commissions/object
  for (const row of world.commissions) row.id = make.uuid()
  const state = row => row.voided ? 'voided' : row.paidAt ? 'paid' : row.dueAt <= exportedAt ? 'due' : 'pending'
  const commissions = world.commissions.map(row => ({
    id: row.id, created_at: plus(row.payment.at, 0.0001), updated_at: plus(row.payment.at, 1), amount: row.amount, currency: 'USD', state: state(row),
    due_at: row.dueAt, paid_at: row.paidAt, voided_at: row.voided ? plus(row.payment.at, 2) : null, campaign: plan[row.partner.campaign],
    sale: { ...sale(row.customer, row.payment), affiliate: affiliate(row.partner) },
  }))
  // developers.rewardful.com/rest-api/payouts/object
  const payouts = world.payouts.map(row => ({
    id: row.id = make.uuid(), currency: 'USD', paid_at: row.paidAt, state: row.paidAt ? 'paid' : 'due', paid_by_id: row.paidAt ? '3e5c04ae-af80-4964-b280-23df034690d4' : null,
    created_at: row.createdAt, updated_at: row.paidAt ?? row.createdAt, amount: row.amount, affiliate: affiliate(row.partner),
    commissions: row.items.map(item => ({ id: item.id, currency: 'USD', stripe_account_id: account, due_at: item.dueAt, paid_at: item.paidAt, created_at: plus(item.payment.at, 0.0001), updated_at: plus(item.payment.at, 1), amount: item.amount })),
  }))
  // Two sign-ups from 2029 that never confirmed, promoted or earned.
  for (const n of [1, 2]) affiliateRows.push({ ...affiliateRows[58], id: make.uuid(), created_at: `2029-05-0${n}T00:00:00.000Z`, first_name: 'test', last_name: null, email: `test${n}@quillnest.example`, confirmed_at: null, state: 'active', links: [], coupon: null })
  const linkRows = world.affiliates.flatMap(partner => [link(partner), ...(partner.extraLink ? [link(partner, partner.extraLink)] : [])]
    .map(row => ({ ...row, affiliate_id: partner.id })))
  const couponRows = world.affiliates.flatMap(partner => [...partner.coupons.map(row => coupon(partner, row)), ...(partner.retired ? [coupon(partner, partner.retired, true)] : [])])
  return {
    ...pages('campaigns', campaignRows), ...pages('affiliates', affiliateRows), ...pages('affiliate_links', linkRows), ...pages('affiliate_coupons', couponRows),
    ...pages('referrals', referrals, 1), ...pages('sales', sales, 2), ...pages('commissions', commissions, 2), ...pages('payouts', payouts, 1),
  }
}

// Stripe's own refund list. It has the dates Rewardful leaves out.
export const billingRefunds = world => world.accounts.flatMap(customer => customer.payments.flatMap(payment =>
  payment.refunds.map(refund => ({ id: refund.id, charge: payment.id, amount: refund.cents, created: refund.at }))))

if (process.argv[1] === import.meta.filename) {
  const folder = process.argv[2]
  if (!folder) throw Error('Name a folder outside the repository')
  const world = company()
  mkdirSync(folder, { recursive: true })
  const files = { ...rewardfulExport(world), 'stripe-refunds.json': billingRefunds(world), 'finance-sheet.json': financeSheet(world, true), 'habits.json': { habits, inbox } }
  for (const [name, value] of Object.entries(files)) writeFileSync(join(folder, name), JSON.stringify(value, null, 1))
}
