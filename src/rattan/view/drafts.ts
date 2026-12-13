import type { Book } from '../model.ts'
import { programmeDrafts } from '../programme/drafts.ts'
import { esc, row } from './frame.ts'

const labels:Record<string,string>={
  id:'Terms ID',programme:'Programme',track:'Track',offering:'Offering',effectiveAt:'Effective date',
  windowDays:'Referral window (days)',holdDays:'Hold (days)',renewalDays:'Renewals (days)',
  rateBps:'Rate (basis points)',bounty:'Bounty (USD cents)',minimum:'Minimum (USD cents)',
  disclosure:'Disclosure',precedence:'Credit priority',bountyRefund:'Bounty refund',currency:'Currency',
  eligibleCustomers:'Eligible customers',qualification:'Qualification',payoutSchedule:'Payout schedule',
  adjustmentRule:'Adjustment rule',promotion:'Promotion','rateBps/bounty':'Rate and bounty',
}

export function draftView(book:Book) {
  const drafts=programmeDrafts(book)
  const cards=drafts.slice().reverse().map((draft,index)=>{
    const {id,proposal,source,assumptions,terms,unresolved,examples,savedBy,savedAt}=draft
    const supplied=Object.entries(terms)
    return `<details${index===0?' open':''}>
      <summary>${esc(id)} · ${unresolved.length?unresolved.length+' unresolved':'Complete proposal'}</summary>
      <div class="detail">
        <small>Saved by ${esc(savedBy)} · ${esc(savedAt.slice(0,16).replace('T',' '))} UTC</small>
        <p class="note" style="white-space:pre-wrap">${esc(proposal)}</p>
        <h3>Source</h3><p>${esc(source??'No source provided')}</p>
        <h3>Assumptions</h3><p style="white-space:pre-wrap">${esc(assumptions??'None recorded')}</p>
        <h3>Proposed terms</h3>
        ${supplied.length?supplied.map(([name,value])=>row(labels[name],value===null||value===''?'Unspecified':value)).join(''):'<p>No terms supplied yet.</p>'}
        ${unresolved.length?`<h3 class="bar">Unresolved at save time</h3>
          ${unresolved.map(issue=>row(labels[issue.field],issue.reason)).join('')}`:
          `<h3 class="bar">Calculation examples</h3>${examples.map(item=>`<p>${esc(item.explanation)}</p>`).join('')}`}
      </div></details>`
  }).join('')
  return `<section class="narrow"><div class="eyebrow">Private · Owners only</div>
    <h1>Programme drafts</h1>
    <p>Review the proposal and open questions before agreeing terms. Saving a draft publishes nothing and creates no payment obligation.</p>
    ${cards||'<section class="panel"><h2>No drafts yet</h2><p>Your paired agent can save a proposal here even before you choose a rate or a referral window.</p></section>'}
    <footer><a href="/docs/agents">How to save a programme draft</a></footer></section>`
}
