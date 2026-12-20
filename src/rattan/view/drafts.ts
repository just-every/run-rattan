import { firstRequest, saving, nextStep } from './draft-guidance.ts'
import type { Book } from '../model.ts'
import { programmeDrafts } from '../programme/drafts.ts'
import { esc } from './frame.ts'
import { type Draft, days, issueDetail, question, savedTerms, status } from './draft-fields.ts'
import { commonOffering, economics, illustrations, sameProposalTerms } from './draft-economics.ts'


const date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const stamp=(at:string)=>`<time datetime="${esc(at)}">${date.format(new Date(at))} · ${esc(at.slice(11,16))} UTC</time>`
const sign='<span class="sign" aria-hidden="true"></span>'

function summary(d:Draft,i:number,showOffering:boolean) {
  const interval=(label:string,key:string)=>`<span class="${key==='holdDays'?'hold':''}"><span>${label}</span><b>${esc(days(d.terms[key]))}</b></span>`
  return `<details id="draft-${i}" class="draft" data-draft="${i}" data-state="${d.unresolved.length?' unresolved':''}"${i===0?' open':''}>
    <summary aria-controls="reading-${i} record-${i}">
      <span class="identity">${showOffering?`<span>${esc(d.terms.offering??'Offering not set')}</span>`:''}
        <b>${esc(d.id)}</b><span>${d.unresolved.length?d.unresolved.length+' unresolved':'Complete proposal'} · ${status(d)}</span><small>Saved ${stamp(d.savedAt)}</small></span>
      <span class="times">${interval('Referral window','windowDays')}${interval('Hold period','holdDays')}${interval('Renewals','renewalDays')}</span>
      ${sign}
    </summary></details>`
}

function record(d:Draft,i:number) {
  return `<details class="record" data-read="${i}" id="record-${i}">
    <summary><span>${esc(d.id)} · Source, assumptions and saved terms</span>${sign}</summary>
    <div class="saved">
      <small>Saved by ${esc(d.savedBy)} · ${stamp(d.savedAt)}</small>
      <p class="note">${esc(d.proposal)}</p>
      <h3>Source</h3><p>${esc(d.source??'No source provided')}</p>
      <h3>Assumptions</h3><p>${esc(d.assumptions??'None recorded')}</p>
      <h3>Proposed terms</h3>${savedTerms(d)}
      ${d.unresolved.length?`<h3>Unresolved at save time</h3>${issueDetail(d)}`:
        `<h3>Calculation examples at save time</h3>${d.examples.map(item=>`<p>${esc(item.explanation)}</p>`).join('')}`}
    </div></details>`
}

function reading(d:Draft,i:number,shared:boolean) {
  const count=d.unresolved.length
  const label=count===0?'Examples at save time':count===1?'One open question':count+' open questions'
  return `<section data-read="${i}" id="reading-${i}">
    <div class="eyebrow"><span>${esc(d.id)}</span> · ${label}</div>
    ${count?question(d):illustrations(d)}
    ${nextStep(d)}
    ${shared?'':economics(d)}
  </section>`
}

export function draftView(book:Book) {
  const drafts=programmeDrafts(book).slice().reverse()
  const offering=commonOffering(drafts)
  const shared=!!sameProposalTerms(drafts)
  const guide='<a href="/docs/agents">How to save a programme draft</a>'
  const crumb='<div class="crumb"><a href="/app">← Statements</a> / <span aria-current="page">Programme drafts</span></div>'
  if(!drafts.length)return `<section class="narrow empty">${crumb}<div class="eyebrow">Private to the company</div>
    <h1>No drafts yet</h1><p>${firstRequest}</p>
    <p>${saving}</p>${guide}</section>`
  return `<section class="proposals">
    ${crumb}<h1>${esc(offering??'Programme drafts')}</h1>
    <p class="privacy"><b>Private to the company.</b> Review the proposal and open questions before agreeing terms. ${saving} A complete draft grants no approval.</p>
    ${drafts.map((d,i)=>summary(d,i,!offering)).join('')}
    <div class="readings">
      ${drafts.map((d,i)=>reading(d,i,shared)).join('')}
      ${shared?`<section class="shared"><h3>${drafts.length===2?'Both proposals':'All proposals'}</h3>${economics(drafts[0])}</section>`:''}
    </div>
    <div class="help">${guide}
      <small>For changes, ask your paired agent for a fresh preview and a new private draft ID.</small></div>
    <div class="records">${drafts.map(record).join('')}</div></section>`
}
