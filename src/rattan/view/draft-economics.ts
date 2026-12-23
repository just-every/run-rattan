import { termFields } from '../programme/terms.ts'
import { type Draft } from './draft-fields.ts'
import { esc } from './frame.ts'

export function commonOffering(drafts:readonly Draft[]) {
  const value=drafts[0]?.terms.offering
  return typeof value==='string'&&value.trim()&&drafts.every(d=>d.terms.offering===value)?value:undefined
}

export function sameProposalTerms(drafts:readonly Draft[]) {
  return drafts.length>1&&commonOffering(drafts)&&drafts.every(d=>
    termFields.every(k=>k==='holdDays'||k==='id'||d.terms[k]===drafts[0].terms[k])&&
    d.unresolved.every(issue=>issue.field==='holdDays'))
}

const amount=(value:number)=>Math.floor(value/100)+'.'+String(value%100).padStart(2,'0')
const usd=(value:number)=>'USD '+amount(value).replace(/\.00$/,'')
const percent=(value:number)=>amount(value).replace(/0$/,'').replace(/\.0$/,'')+'%'
const date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})

export function economics(draft:Draft) {
  const {terms:t,unresolved}=draft
  const known=(key:string)=>Object.hasOwn(t,key)&&!unresolved.some(i=>i.field===key)
  const currencyIssue=unresolved.some(i=>i.field==='currency')
  const phrases:string[]=[]
  if(currencyIssue)phrases.push('Check the saved currency before interpreting amounts.')
  if((!t.bounty||!currencyIssue)&&known('rateBps')&&known('bounty')&&!unresolved.some(i=>i.field==='rateBps/bounty')){
    const reward=t.bounty?usd(Number(t.bounty))+' bounty':percent(Number(t.rateBps))+' of eligible net collections'
    const sale=known('qualification')&&known('renewalDays')&&t.renewalDays===0?' on the first qualifying paid sale':''
    const customer=known('eligibleCustomers')&&t.eligibleCustomers!=='any'?
      (t.eligibleCustomers==='new'?' to a new customer':' to an existing customer'):''
    phrases.push(reward+sale+(sale?customer:'')+'.')
  }
  const credit=t.track==='agency'&&String(t.precedence).startsWith('introduction')?'Credit goes to the documented agency introduction.':''
  const start=known('effectiveAt')?('Proposed start '+(String(t.effectiveAt).length===10?
    date.format(new Date(String(t.effectiveAt))):esc(t.effectiveAt))+'.'):''
  if(credit||start)phrases.push([credit,start].filter(Boolean).join(' '))
  const payouts=known('payoutSchedule')?({weekly:'Weekly',monthly:'Monthly',manual:'Manual'}[String(t.payoutSchedule)]+' payouts'):''
  const minimum=!currencyIssue&&known('minimum')?'USD '+amount(Number(t.minimum))+' minimum':''
  if(payouts||minimum)phrases.push('<b>'+[payouts,minimum].filter(Boolean).join(' · ')+'</b>')
  return phrases.map(p=>`<p>${p}</p>`).join('')
}

export function illustrations({terms,examples}:Draft) {
  const hold=terms.holdDays===0?'No extra days before commission matures':
    'Commission matures after '+terms.holdDays+(terms.holdDays===1?' day':' days')
  const rows=examples.map(item=>{
    if(terms.bounty||terms.renewalDays)return `<p>${esc(item.explanation)}</p>`
    const renewal=item.sale==='renewal'
    const label=renewal?'Renewal':item.sale==='first'?'First sale':
      'After a '+usd(examples[0].basisCents-item.basisCents)+' discount'
    const value=renewal?'No renewal commission':
      usd(item.basisCents)+' × '+percent(Number(terms.rateBps))+' = '+usd(item.commissionCents)
    return `<div class="calc"><span>${label}</span><b>${value}</b></div>`
  })
  return `<h2>${esc(hold)}</h2><p>Payout checks still apply.</p>${rows.join('')}`
}
