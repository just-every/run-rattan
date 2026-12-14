import type { Book, Context, Fact, Line, Partner } from '../model.ts'
import { esc, money, row } from './frame.ts'

const total=(items:{cents:number}[])=>items.reduce((n,l)=>n+l.cents,0)
const day=(value:string)=>new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value))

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

export function statement(book:Book,partner:Partner,mode:Fact['mode'],ctx:Context,revision:number,heading:string) {
  const owner=ctx.role==='owner'
  const lines=book.lines.filter(l=>l.partnerId===partner.id&&l.mode===mode)
  const sales=[...new Set(lines.map(l=>l.saleId))]
  const batches=book.batches.filter(b=>b.partnerId===partner.id&&b.mode===mode)
  const receipts=book.receipts.filter(r=>batches.some(b=>b.id===r.batchId))
  const paid=total(receipts.filter(r=>r.status==='settled'))
  const gross=total(lines.filter(l=>l.cents>0)), earned=total(lines)
  const dates=lines.map(l=>l.occurredAt).sort()
  const period=dates.length?day(dates[0])+' – '+day(dates[dates.length-1]):'No accruals yet'
  const activity=sales.map(id=>{
    const sale=book.facts.find(f=>f.saleId===id&&f.kind==='sale')
    const entries=lines.filter(l=>l.saleId===id)
    const decision=book.decisions.find(d=>d.saleId===id)
    const claims=book.claims.filter(c=>decision?.considered.includes(c.id)&&(owner||c.partnerId===partner.id))
    const terms=book.terms.find(t=>t.id===entries[0].termsId)
    const intro=claims.find(c=>c.id===decision?.claimId&&c.partnerId===partner.id&&c.kind==='introduction'&&entries.every(l=>l.claimId===c.id))
    const note=owner?[intro&&'Introduction '+intro.evidence,commissionNote(entries,book.facts)].filter(Boolean).join(' · '):''
    return `<details><summary><span>${money(total(entries))}</span>${esc(sale?.offering??'Sale')} · ${esc(owner?sale?.evidence??id:id)}${note?'<br><small>'+esc(note)+'</small>':''}</summary><div class="detail">
      ${owner&&decision?'<p>'+esc(decision.reason)+'</p>':''}
      ${claims.map(c=>row((c.id===decision?.claimId?'Credited ':'Considered ')+c.kind,(owner?book.partners.find(p=>p.id===c.partnerId)?.name+' · ':'')+day(c.occurredAt)+(owner?' · '+c.evidence:''))).join('')}
      ${terms?row('Terms '+(mode==='shadow'?partner.evidence:terms.id),terms.rateBps?terms.rateBps/100+'% of net collections':money(terms.bounty)+' first sale'):''}
      ${entries.map(l=>row((book.facts.find(f=>f.id===l.factId)?.kind??'Correction')+' · '+day(l.occurredAt)+' · '+money(l.basis)+' basis',money(l.cents))+
        '<p><small>'+esc(owner?l.reason+' · '+(book.facts.find(f=>f.id===l.factId)?.evidence??l.factId):'Matures '+day(l.maturesAt))+'</small></p>').join('')}
    </div></details>`
  }).join('')
  return `<section class="hero"><div><div class="eyebrow">${esc(mode)} · Partner statement</div><h1>${esc(heading)}</h1>
    <p>${esc(period)}</p><p>${sales.length} credited ${sales.length===1?'sale':'sales'} · USD</p>
    <br><small>${mode==='live'?'Only evidenced receipts reduce the balance.':'This balance is separate from live obligations. No money moves.'}</small></div>
    <div class="panel"><div class="eyebrow">Outstanding balance</div><div class="amount" data-cents="${earned-paid}">${money(earned-paid)}</div>
    ${row('Gross commission',money(gross))}${row('Adjustments',money(earned-gross))}${row('Recorded settlements',money(paid))}</div></section>
    <div class="bar"><h2>How you earned it</h2><small>Revision ${revision}</small></div>
    ${activity||'<p>No commission entries for this selection.</p>'}
    <div class="bar"><h2>Settlement history</h2></div>
    ${batches.map(b=>`<div class="panel">${row('Prepared · '+b.id,money(b.cents))}${receipts.filter(r=>r.batchId===b.id).map(r=>row(r.status+' · '+day(r.occurredAt),money(r.cents))).join('')}</div>`).join('')||'<p>No batches prepared. A statement alone does not show payment.</p>'}
    <footer>Amounts use the programme terms in effect for each referral. Dates are in UTC. <a href="/docs/agents">Agent tools</a></footer>`
}
