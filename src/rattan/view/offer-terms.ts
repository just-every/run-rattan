import type { Terms } from '../model.ts'
import type { ProgrammeTerms } from '../programme/terms.ts'
import { date, money, row } from './frame.ts'

// The person accepting an offer agrees to every rule in it, so each one is said in full words.
const days=(count:number)=>count+(count===1?' day':' days')
const credit:Record<Terms['precedence'],string>={
  introduction:'A named introduction comes before a link or code',
  'introduction-code-link':'A named introduction comes first, then a code used at checkout, then a link',
  code:'A code used at checkout comes before other claims',
  first:'The earliest claim',
}
const customers={new:'New customers',existing:'Existing customers',any:'New and existing customers'}
const payouts={weekly:'Every week',monthly:'Every month',manual:'When the company arranges it'}
const adjustments={'carry-forward':'It comes off your next payment','manual-review':'The company reviews it with you'}

export function offerTerms(t:Terms&Partial<ProgrammeTerms>&{publishedAt?:string}) {
  return [
    row('You earn',t.rateBps?t.rateBps/100+'% of what the customer pays, after discounts and refunds and without tax':money(t.bounty)+' for a customer’s first payment'),
    row('On which payments',t.renewalDays?`The first payment and those in the ${days(t.renewalDays)} after it`:'The first payment only'),
    row('For',t.track==='agency'?'Businesses you introduce by name':'Customers who come through your link or code'),
    row('Product',t.offering),
    t.eligibleCustomers?row('Which customers',customers[t.eligibleCustomers]):'',
    row('Your introduction counts for',days(t.windowDays)+' before the first payment'),
    row('If two partners claim one customer',credit[t.precedence]),
    row('Held after each payment',days(t.holdDays)),
    t.payoutSchedule?row('Paid out',payouts[t.payoutSchedule]):'',
    row('Smallest payout',money(t.minimum)),
    t.bounty?row('If the customer gets part of the money back',t.bountyRefund==='full'?'You give back the whole amount':'You give back the same share'):'',
    t.adjustmentRule?row('A refund after you were paid',adjustments[t.adjustmentRule]):'',
    row('What you must tell people',t.disclosure),
    t.promotion?row('How you may promote it',t.promotion):'',
    row('Terms',`${t.programme} · version ${t.id}`),
    row('Offered by the company since',date(t.effectiveAt)),
    t.publishedAt?row('Published',date(t.publishedAt)):'',
  ].join('')
}
