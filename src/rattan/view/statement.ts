import type { Book, Fact, Line } from '../model.ts'
import { esc, money, query, row, split, date, noBatches, note, toolLink } from './frame.ts'
import { link, modes, type Sale, type Statement } from './ledger.ts'
import { backNote, card } from './balances.ts'
import { milestones, rate, timeline } from './timeline.ts'
import { paper } from './kit.ts'
import { kit } from '../portal/materials.ts'
import { partnerView } from '../portal/index.ts'

const total=(items:{cents:number}[])=>items.reduce((n,l)=>n+l.cents,0)

function commissionNote(entries:Line[],facts:Fact[]) {
  const credits=entries.filter(l=>l.factId===l.saleId)
  if(credits.length!==1)return ''
  const credit=credits[0]
  if(entries.length===1)return credit.cents===0?'No commission earned':''
  const offsets=entries.filter(l=>l!==credit)
  // Only describe a refund offset when the entire reduction traces to refund facts.
  if(credit.cents<=0||offsets.some(l=>l.cents>=0||l.claimId!==credit.claimId||l.termsId!==credit.termsId))return ''
  const refunds=offsets.every(l=>facts.some(f=>f.id===l.factId&&f.saleId===l.saleId&&f.mode===l.mode&&f.kind==='refund'))
  if(!refunds)return offsets.length===1?offsets[0].reason+' · '+money(offsets[0].cents):''
  const count=new Set(offsets.map(l=>l.factId)).size
  const subject=count===1?'Refund':count+' refunds'
  const reduction=-total(offsets)
  if(reduction===credit.cents)return subject+' fully offset the '+money(credit.cents)+' commission'
  return subject+' reduced the '+money(credit.cents)+' commission by '+money(reduction)
}

function summary(s:Sale,id:string){
  const intro=s.considered.find(c=>c.id===s.decision?.claimId&&c.partnerId===id&&c.kind==='introduction'&&s.entries.every(l=>l.claimId===c.id))
  const commission=s.shadowRefunds&&s.shadowRefunds.basisCents===undefined&&!s.shadowRefunds.unearned?'Sale basis needs reconciliation':commissionNote(s.entries,s.activity)
  const detail=[intro&&'Introduction '+intro.evidence,commission,
    !s.decision?.claimId?'Needs reconciliation':!s.credited?'Considered, not credited':'',s.contested&&'Disputed'].filter(Boolean).join(' · ')
  return `<strong>${s.decision?.claimId||s.entries.length?money(s.due):'—'}</strong>${esc(s.fact.offering)} · ${esc(s.fact.evidence)}
    ${detail?'<small>'+esc(detail)+'</small>':''}`
}
function refundEvidence(s:Sale){
  if(!s.shadowRefunds)return ''
  const {refunds,basisCents,unearned}=s.shadowRefunds
  const items=refunds.map(({fact,previous})=>{
    const current=previous!==undefined&&fact.cents===0?'Withdrawn':money(fact.cents)
    return row(date(fact.occurredAt)+' · '+fact.evidence,current+(previous===undefined?'':' (was '+money(previous)+')'))
  }).join('')
  const basis=unearned?'<p>'+(unearned==='after_partner_left'?'Paid after its partner left':'Paid after its earning period')+'. No commission applies.</p>':basisCents===undefined?
    '<p>Sale basis needs reconciliation. The balance includes only posted entries. Check pending changes with your agent before recording another refund.</p>':
    row('Reconciled sale basis',money(basisCents))
  return `<section class="note"><h3>Refunds on file</h3>${items}${basis}</section>`
}
function compare(book:Book,s:Sale,index:number){
  return `<dialog class="compare" id="compare-${index}" aria-labelledby="claims-${index}"><form method="dialog"><button class="secondary">Close</button></form><h2 id="claims-${index}">Compare claims</h2><div class="detail fields">${s.considered.map(c=>{
    const p=book.partners.find(p=>p.id===c.partnerId)
    return `<div><h3>${esc(p?.name)}</h3>${row(c.kind,c.evidence)}${row('Recorded',date(c.occurredAt))}
      ${row('Terms',s.fact.mode==='shadow'?p?.evidence:c.termsId)}${row('Decision',!s.decision?.claimId?'Unresolved':s.decision.claimId===c.id?'Credited':'Considered, not credited')}</div>`
  }).join('')}</div></dialog>`
}
function history(book:Book,r:Statement){
  const linked=new Set(r.groups.flatMap(s=>s.considered.map(c=>c.id)))
  const claims=book.claims.filter(c=>c.partnerId===r.partner.id&&!linked.has(c.id)&&!book.decisions.some(d=>d.considered.includes(c.id)))
  return `<h2>Settlement history</h2>${r.batches.map(b=>`<section class="panel">
    <a href="${query('/app/payouts',{batch:b.id})}">${esc(b.id)}</a>${row('Batch cut-off · '+date(b.cutoff),money(b.cents))}
    ${book.receipts.filter(rc=>rc.batchId===b.id).map(rc=>row((rc.status==='unknown'?'Outcome unknown':rc.status)+' · '+date(rc.occurredAt)+' · '+(rc.returnEvidence??rc.evidence),money(rc.cents))).join('')}</section>`).join('')||'<p>'+noBatches+'</p>'}
    <h2>Referral history</h2>${claims.map(c=>`<details><summary>${esc(c.kind)} · ${esc(c.offering)} · ${esc(c.occurredAt.slice(0,10))}</summary>
    <div class="detail">${row('Claim',c.evidence)}${milestones(book,c).map(m=>row(date(m.at),m.title)).join('')}</div></details>`).join('')||'<p>No unlinked referrals.</p>'}
    <footer>Amounts use the programme terms in effect for each referral. Dates are in UTC.</footer>`
}
export function statement(book:Book,r:Statement,now:string,revision:number,params:URLSearchParams){
  const {partner,mode,groups,label,count,totals}=r
  const base=link(partner.id,mode)
  const dates=groups.flatMap(s=>s.activity.map(f=>Date.parse(f.occurredAt))).sort((a,b)=>a-b)
  const period=dates.length?date(new Date(dates[0]).toISOString())+' – '+date(new Date(dates.at(-1)!).toISOString()):'No accruals yet'
  const sale=params.get('sale')
  const limit=Math.max(20,Number(params.get('show'))||0,groups.findIndex(s=>s.fact.id===sale)+1)
  const details=groups.slice(0,limit).map((s,i)=>`<details class="sale"${s.fact.id===sale?' open':''}><summary>${summary(s,partner.id)}</summary>
    ${refundEvidence(s)}${timeline(book,s,now,revision,i)}${s.considered.length>1?compare(book,s,i):''}</details>`).join('')
  const heading=`<h1>How ${esc(label)} earned it</h1><p class="lead">${period} · ${count} credited ${count===1?'sale':'sales'} · USD · Revision ${revision}</p>
    <nav class="tabs modes" aria-label="Mode">${modes.map(m=>`<a href="${link(partner.id,m)}"${mode===m?' aria-current="page"':''}>${m}</a>`).join('')}</nav>`
  const primary=`<a class="button" href="${base}&amp;preview=1">Preview statement</a>
    <button class="tip secondary" aria-label="More actions" popovertarget="actions">•••</button>
    <nav id="actions" popover aria-label="More actions">
      <a download href="${query('/app/report.csv',{partnerId:partner.id,mode})}">Download CSV</a>
      ${totals.back?'':mode==='live'?toolLink('payout','Add to payout batch · Agent guide'):'<span aria-disabled="true">Add to payout batch · '+mode+' balances offer $0.00 for submission.</span>'}
      ${mode==='shadow'?'<a href="/app/import">Re-run close</a>':''}
      ${toolLink('claim','Dispute evidence · Agent guide')}</nav>`
  const extra=totals.back?backNote:mode==='live'?'Only evidenced receipts reduce the balance.':note
  return split(heading+`<section aria-label="How you earned it">${details||'<p>No commission entries for this selection.</p>'}
    ${groups.length>limit?`<a href="${base}&amp;show=${limit+20}">Show 20 more</a>`:''}</section>`+history(book,r),
    card((mode==='live'?'':mode==='shadow'?'Shadow · ':'Test · ')+'Partner statement',totals,primary)+'<p>'+extra+'</p>')
}

export function preview(book:Book,r:Statement,now:string,revision:number){
  const {partner,mode,terms,groups,totals}=r
  const live=mode==='live'
  const sharing=live?kit(book,partner.id,partner.termsId,!partner.endedAt||Date.parse(partner.endedAt)>Date.parse(now),Date.parse(now)).statementSharing:''
  const body=live?paper(partnerView(book,partner.id,'finance',now)):
    `<article class="panel paper"><div class="eyebrow">${mode} · Partner statement · Revision ${revision}</div>
    <h2>${esc(partner.name)}</h2><p>${terms?esc(mode==='shadow'?partner.evidence:terms.id)+' · '+rate(terms):''}</p>
    <h3>How you earned it</h3>${groups.map(s=>`<h3>${esc(s.fact.offering)} · ${esc(s.fact.evidence)}</h3>
      ${refundEvidence(s)}${s.shadowRefunds&&s.entries.length?'<h3>Posted commission</h3>':''}
      ${s.entries.map(l=>row(l.reason+' · '+(s.activity.find(f=>f.id===l.factId)?.evidence??l.factId)+' · '+money(l.basis)+' basis',money(l.cents))).join('')}
      ${!s.decision?.claimId?'<p>Needs reconciliation</p>':!s.credited?row('Considered, not credited','$0.00'):''}
      ${mode==='shadow'&&s.considered.length>1&&terms?.precedence.startsWith('introduction')&&s.considered.some(c=>c.id===s.decision?.claimId&&c.kind==='introduction')?
        '<p>'+(s.credited?'Another claim on this sale was considered and not credited. ':'')+'The agreement credits the earlier documented introduction.</p>':''}`).join('')}
      ${row('Outstanding balance',money(totals.due))}<p>${note}</p></article>`
  return split(`<a href="${link(partner.id,mode)}">‹ Back to timeline</a><h1>Statement preview${live?' <span class="tag">Live</span>':''}</h1>${body}`,
    `<section class="panel"><h2>${live?'Partner access':'Private to the company'}</h2>${live?
    row('Detail shared',sharing)+partner.contacts.map(c=>c.role==='sales'?`<div class="unavailable">${row(c.email,'Sales only · sees no finance detail')}</div>`:row(c.email,'Finance')).join('')+'<p>Access requires an active membership.</p>':
    '<p>This comparison stays in the owner workspace. No money moves.</p>'}<p>Nothing is sent.</p>
    <a class="button" href="${link(partner.id,mode)}">Return to statement</a></section>`)
}
