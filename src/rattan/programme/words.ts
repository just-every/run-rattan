import type { Data } from '../model.ts'
import { validateTerms, type ProgrammeTerms } from './terms.ts'

const days = (count: number) => count + (count === 1 ? ' day' : ' days')
const usd = (cents: number) => 'USD ' + (cents / 100).toFixed(2)
const customers = { new: 'New customers only', existing: 'Existing customers only', any: 'New and existing customers' }
const credit = {
  introduction: 'If two partners claim one customer, a named introduction wins',
  'introduction-code-link': 'If two partners claim one customer, a named introduction wins, then a code used at checkout, then a link',
  code: 'If two partners claim one customer, a code used at checkout wins',
  first: 'If two partners claim one customer, the earliest claim wins',
}
const payouts = { weekly: 'Paid out every week', monthly: 'Paid out every month', manual: 'Paid out when the company arranges it' }
const adjustments = {
  'carry-forward': 'A refund after a partner was paid comes off the next payout',
  'manual-review': 'A refund after a partner was paid is looked at by the company',
}

function lines(t: ProgrammeTerms): string[] {
  return [
    t.rateBps ? `Partners earn ${t.rateBps / 100}% of what the customer pays, after discounts and refunds and without tax`
      : `Partners earn ${usd(t.bounty)} for a customer’s first payment`,
    t.renewalDays ? `On the first payment and those in the ${days(t.renewalDays)} after it` : 'On the first payment only',
    `Product: ${t.offering}`,
    customers[t.eligibleCustomers],
    t.track === 'agency' ? 'For businesses a partner introduces by name' : 'For customers who come through a partner’s link or code',
    `A click or introduction counts for ${days(t.windowDays)}`,
    credit[t.precedence],
    `Commission is held for ${days(t.holdDays)} after each payment`,
    payouts[t.payoutSchedule],
    `Smallest payout: ${usd(t.minimum)}`,
    ...t.bounty ? [t.bountyRefund === 'full' ? 'A partial refund takes back the whole amount' : 'A partial refund takes back the same share'] : [],
    adjustments[t.adjustmentRule],
    `What partners must tell people: ${t.disclosure}`,
    `How they may promote it: ${t.promotion}`,
    `Programme ${t.programme}, in force from ${t.effectiveAt.slice(0, 10)}`,
    'A partner earns under these terms from their own start, which is recorded for each partner',
  ]
}

/** Submitted terms as the company owner reads them before saying yes. */
export function termsInWords(data: Data): string[] {
  const { terms, issues } = validateTerms(data)
  return terms ? lines(terms) : ['These terms are not complete and cannot be published', ...issues.map(issue => `${issue.field}: ${issue.reason}`)]
}
