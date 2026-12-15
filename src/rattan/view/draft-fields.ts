import type { programmeDrafts } from '../programme/drafts.ts'
import { termFields, nonnegative } from '../programme/terms.ts'
import { esc, money } from './frame.ts'

export type Draft = ReturnType<typeof programmeDrafts>[number]

const labels:Record<string,string>={
  id:'Terms ID',programme:'Programme',track:'Track',offering:'Offering',effectiveAt:'Effective date',
  windowDays:'Referral window (days)',holdDays:'Hold period (days)',renewalDays:'Renewals (days)',
  rateBps:'Rate (basis points)',bounty:'Bounty',minimum:'Minimum',
  disclosure:'Disclosure',precedence:'Credit priority',bountyRefund:'Bounty refund',currency:'Currency',
  eligibleCustomers:'Eligible customers',qualification:'Qualification',payoutSchedule:'Payout schedule',
  adjustmentRule:'Adjustment rule',promotion:'Promotion','rateBps/bounty':'Rate and bounty',
}

export const holdQuestion='How many days should commission be held after collection?'
export const needsHold=(draft:Draft)=>draft.unresolved.some(issue=>issue.field==='holdDays')

const isAmount=(field:string)=>field==='bounty'||field==='minimum'

function fieldLabel(draft:Draft,field:string) {
  if(!isAmount(field))return labels[field]
  const rejected=draft.unresolved.some(issue=>issue.field==='currency')
  if(!rejected)return labels[field]+' (USD cents)'
  return labels[field]+(Object.hasOwn(draft.terms,field)?' (saved input)':'')
}

export function status(draft:Draft) {
  const issues=draft.unresolved
  if(!issues.length)return 'Complete at save time'
  const first=needsHold(draft)?'holdDays':issues[0].field
  const name=first==='holdDays'?'Hold period':fieldLabel(draft,first)
  const action=Object.hasOwn(draft.terms,first)||first==='rateBps/bounty'?'needs review':'needed'
  return name+' '+action+' at save time'+(issues.length>1?' · '+(issues.length-1)+' more':'')
}

// Quote invalid text (including an empty string or "0") so it cannot pass for a number.
function supplied(value:unknown,invalid:boolean) {
  if(value===undefined)return 'Not set'
  if(invalid&&typeof value==='string')return JSON.stringify(value)
  return String(value)
}

export function days(value:unknown) {
  return nonnegative(value)===undefined?supplied(value,true):value+(value===1?' day':' days')
}

export function savedTerms(draft:Draft) {
  const {terms,unresolved}=draft
  return termFields.filter(name=>Object.hasOwn(terms,name)||name==='holdDays').map(name=>{
    const invalid=unresolved.some(issue=>issue.field===name)
    const number=nonnegative(terms[name])
    const human=number!==undefined&&!invalid&&!unresolved.some(i=>i.field==='currency')&&isAmount(name)
    const percent=number!==undefined&&!invalid&&name==='rateBps'
    const label=human?labels[name]+' (USD)':percent?'Rate':fieldLabel(draft,name)
    const value=human?money(number!):percent?number!/100+'%':supplied(terms[name],invalid)
    return `<div class="row${name==='holdDays'?' hold':''}"><span>${label}</span>
      <strong>${esc(value)}</strong></div>`
  }).join('')
}

export function issueDetail(draft:Draft) {
  return draft.unresolved.map(({field,reason})=>{
    const hold=field==='holdDays'
    const missing=!Object.hasOwn(draft.terms,field)
    let hint=''
    if(hold)hint=(missing?'No value supplied.':'Check the supplied value.')+' Use a whole number of days, starting at 0.'
    else if(isAmount(field)&&missing)hint='· No value supplied.'
    return `<p><b>${hold?'Hold period':fieldLabel(draft,field)}</b> ${hint}</p><p><small>Saved reason · ${esc(reason)}</small></p>`
  }).join('')
}

export function question(draft:Draft) {
  if(!needsHold(draft))return '<h2>Review the unresolved terms</h2><p>Examples need complete terms.</p>'
  const missing=!Object.hasOwn(draft.terms,'holdDays')
  return `<h2>${holdQuestion}</h2><p>Use 0 for no extra hold. ${missing?
    'No examples because the hold period is missing.':'No examples because the supplied hold period is invalid.'}</p>`
}
