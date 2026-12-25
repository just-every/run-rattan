import type { Batch, Book, Context } from '../model.ts'
import { receivedCents } from '../payout/received.ts'
import type { Access } from '../membership/sign-in.ts'
import { contact, giveTogether, signIn } from './access.ts'
import { records, acceptanceFor } from '../membership/records.ts'
import { withdrawal } from '../membership/withdraw.ts'
import { programmeDrafts } from '../programme/drafts.ts'
import { commands } from '../commands.ts'
import { date, esc, money, query, row, split, toolLink } from './frame.ts'
import { wentBack } from '../migration/went-back.ts'
import { backNote } from './balances.ts'
import { link, names } from './ledger.ts'
import { rate, termLink } from './timeline.ts'

export function partners(book:Book,ctx:Context,access:ReadonlyMap<string,Access>=new Map()){
  const labels=names(book)
  const list=book.partners.map(p=>{
    const t=book.terms.find(t=>t.id===p.termsId)
    return `<details class="membership"><summary><span>${esc(labels.get(p.id))}<small>${esc(t?.programme)}</small></span>
      <span>${esc(t?.track)}<small>${esc(p.termsId.startsWith('shadow-')?p.evidence:p.termsId)}</small></span>
      <span>${p.contacts.length} contacts<small>${p.endedAt&&p.endedAt<=ctx.now?'Ended':'Accepted · '+date(p.acceptedAt)}</small></span></summary>
    <div class="detail">${row('Membership ID',p.id)}${row('Accepted',p.evidence)}${row('Terms version',p.termsId)}
    ${p.contacts.map(c=>p.endedAt&&p.endedAt<=ctx.now?row(c.email,'no access, the membership has ended'):contact(c.email,c.role)).join('')||'<p>No contacts assigned.</p>'}
    <div class="bar"><a href="${query('/app',{partner:p.id})}">Statement</a> <a href="${termLink(p.termsId)}">Terms</a></div></div></details>`
  })
  const entries=records(book)
  const offers=entries.flatMap(o=>{
    if(o.kind!=='invite')return []
    const state=acceptanceFor(book,'invite',o.id)?'Accepted':withdrawal(book,o.id)?'Withdrawn':Date.parse(o.expiresAt)<=Date.parse(ctx.now)?'Expired':'Open'
    const t=book.terms.find(t=>t.id===o.termsId)
    return {offer:o,open:state==='Open',html:`<details><summary>${esc(o.name)} · ${state}</summary><div class="detail">${t?row('Terms offered',rate(t)+' · '+t.id):''}${row(state==='Withdrawn'?state:'Expires',date(o.expiresAt))}
      ${contact(o.email,o.role)}${o.resendOf?row('Resent from',o.resendOf):''}
      ${entries.map(d=>d.kind==='delivery'&&d.inviteId===o.id?row(date(d.at),d.status):'').join('')}
      ${signIn(o.id,access.get(o.id))}</div></details>`}
  })
  // An open invitation waits for someone, so it stands above a long list of names.
  const open=offers.filter(o=>o.open).map(o=>o.html).join(''),closed=offers.filter(o=>!o.open).map(o=>o.html).join('')
  return split('<h1>Partners</h1><p class="lead">Memberships and accepted terms</p>'+(open&&'<h2>Open invitations</h2>'+giveTogether(offers.map(o=>o.offer),access)+open)+
    '<div class="member-cols"><span>Partner</span><span>Track and terms</span><span>Access</span></div>'+(list.join('')||'<p>No memberships yet.</p>'),
    `<section class="panel"><h2>Invitations</h2>${closed||(open?'<p>All invitations are open.</p>':'<p>No invitations recorded.</p>')}
    <p>Only the named recipient can accept a version.</p>${toolLink('invite','Invite a partner · Agent guide')}</section>`)
}
export function programme(book:Book,params:URLSearchParams){
  const t=params.has('version')?book.terms.find(t=>t.id===params.get('version')):book.terms.at(-1)
  const drafts=programmeDrafts(book)
  const state=(id:string)=>{
    const version=book.terms.find(t=>t.id===id)
    if(version&&'publishedAt' in version)return 'Published'
    if(id.startsWith('shadow-')&&book.extra.shadow?.some(r=>book.partners.some(p=>p.id===r.partnerId&&p.termsId===id)||
      book.claims.some(c=>c.termsId===id&&book.decisions.some(d=>d.saleId===r.saleId&&d.considered.includes(c.id)))))return 'Shadow'
    return 'Terms version'
  }
  const list=book.terms.slice().reverse().map(v=>`<a class="choice" href="${termLink(v.id)}"${v===t?' aria-current="page"':''}>${esc(v.programme)} · ${esc(v.track)}
    <small>${state(v.id)} · ${esc(v.offering)} · ${date(v.effectiveAt)} · ${esc(v.id)}</small></a>`)
  const left=`<h1>Programme</h1><p class="lead">Review terms and compare proposals before agreeing to a change.</p>
    <a class="choice" href="/app/drafts">Programme drafts (${drafts.length})<small>Private to the company</small></a>
    <h2>Terms versions</h2>${list.join('')||'<p>No saved versions.</p>'}`
  const terms=t?`<h2>${esc(t.offering)}</h2>${row(state(t.id),t.id)}<p>${esc(t.programme)} · ${esc(t.track)}</p>
    ${row('Commission',rate(t))}${row('Credit priority',t.precedence)}${row('Referral window',t.windowDays+' days')}
    ${row('Hold period',t.holdDays+' days')}${row('Renewals',t.renewalDays+' days')}${row('Minimum',money(t.minimum))}
    ${row('Bounty refund',t.bountyRefund)}${row(state(t.id)==='Shadow'?'Accepted terms reference':'Disclosure',t.disclosure)}
    <h3>Calculation example</h3><p>A qualifying $100.00 first sale earns ${money(t.rateBps||t.bounty)}.</p>`:'<h2>Plan your first programme</h2>'
  return split(left,'<section class="panel">'+terms+toolLink('programme','Preview a change · Agent guide')+'</section>')
}

export function payouts(book:Book,ctx:Context,params:URLSearchParams){
  const labels=names(book)
  const outcome=(b:Batch)=>{
    const seen=book.receipts.filter(r=>r.batchId===b.id),paid=seen.reduce((n,r)=>n+receivedCents(r),0)
    if(!seen.length)return 'No receipt'
    return paid&&paid<b.cents?money(paid)+' settled':seen.at(-1)!.status==='unknown'?'Outcome unknown':seen.at(-1)!.status
  }
  const batch=params.has('batch')?book.batches.find(b=>b.id===params.get('batch')):book.batches.at(-1)
  const menu=book.batches.slice().reverse().map(b=>`<a class="choice" href="${query('/app/payouts',{batch:b.id})}"${b===batch?' aria-current="page"':''}>${esc(labels.get(b.partnerId))} · ${esc(b.id)}<small>${date(b.cutoff)} · ${b.mode} · ${money(b.cents)} · ${outcome(b)}</small></a>`).join('')
  const main='<h1>Payouts</h1><p class="lead">A staged payment batch is not proof of payment.</p>'+menu
  const help=toolLink('payout','Record receipts · Agent guide')
  if(!batch)return split(main+'<p>No batches prepared.</p>',help)
  const receipts=book.receipts.filter(r=>r.batchId===batch.id)
  const items=receipts.map(r=>row((r.status==='unknown'?'Outcome unknown':r.status)+' · '+date(r.occurredAt)+' · '+(r.returnEvidence??r.evidence),money(r.cents))).join('')
  const lines=batch.lineIds.map(id=>{
    const l=book.lines.find(l=>l.id===id&&l.partnerId===batch.partnerId&&l.mode===batch.mode)
    if(!l)return row(id,'Needs reconciliation')
    const f=book.facts.find(f=>f.id===l.factId)
    return `<a class="row" href="${link(l.partnerId,l.mode,l.saleId)}"><span>${esc(f?.evidence??id)} · ${esc(l.reason)}</span><b>${money(l.cents)}</b></a>`
  }).join('')
  let status:string
  try{
    const detail=commands['payout.export'](book,{id:batch.id},ctx) as {
      status:string,stale:boolean,settledCents:number,outstandingCents:number,pendingTransfer:null|{cents:number|null},availableToSubmitCents:number}
    const back=batch.mode==='live'&&detail.outstandingCents>0&&wentBack(book,batch.partnerId)
    // A transfer already sent from here can still arrive. The old tool's own last run cannot come from here.
    const left=back&&(!detail.pendingTransfer||batch.paidBySource)
    status=row('Settled',money(detail.settledCents))+row(left?'Left to the old tool':'Outstanding',money(detail.outstandingCents))+
      row('Available to submit',money(detail.availableToSubmitCents))+
      (back?`<p>${backNote}</p>`:detail.stale?'<p>Batch changed. Reconcile the entries before reuse.</p>':'')+
      (detail.pendingTransfer?'<p class="notice">No replacement payment is shown until the provider confirms.</p>':'')
  }catch{status='<p class="notice">Batch history needs reconciliation.</p>'}
  return split(main+'<h2>Commission entries</h2>'+lines+'<h2>Finance receipts</h2>'+ (items||'<p>No recorded receipts.</p>'),
    `<section class="panel"><h2>${esc(batch.id)}</h2><p>${batch.mode} · Cut-off ${date(batch.cutoff)}</p>${row('Prepared',money(batch.cents))}${status}<p>${help}</p></section>`)
}
