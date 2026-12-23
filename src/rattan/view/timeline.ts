import { linkHistory } from '../claims/index.ts'
import type { Book, Claim, Terms } from '../model.ts'
import type { StripeReceipt } from '../billing/stripe.ts'
import type { StripeScope } from '../billing/webhook.ts'
import type { Sale } from './ledger.ts'
import { date, esc, money, noBatches, query } from './frame.ts'

type Event={at:string,title:string,detail:string,delta?:number,badge?:string,hollow?:boolean}
const kinds={introduction:'Introduction recorded',registration:'Registration recorded',code:'Checkout code used',link:'Referral link used'}
const signed=(n:number)=>n>0?'+'+money(n):money(n).replace('-','−')
export const rate=(t:Terms)=>t.rateBps?t.rateBps/100+'% of net collections':money(t.bounty)+' first sale'
export const termLink=(id:string)=>query('/app/programme',{version:id})

export function milestones(book:Book,c:Claim):Event[]{
  const list:Event[]=[]
  for(const item of book.extra['claims.milestones']??[])if(item.claimId===c.id){
    list.push({at:String(item.occurredAt),title:'Referral · '+String(item.stage??item.status),detail:esc(item.evidence),hollow:true})
  }
  const links=linkHistory(book,c.id)
  for(const item of links){
    const withdrawn=item.status==='withdrawn'
    const title=withdrawn?'CRM link withdrawn':item===links.at(-1)?'Linked in CRM':'Previous CRM link'
    list.push({at:String(withdrawn?item.recordedAt:item.readBackAt),title,
      detail:esc(withdrawn?item.withdrawnRef:item.externalRef),hollow:true})
  }
  return list
}
function observed(book:Book,sale:Sale):Event[]{
  const rows:Event[]=[]
  for(const c of book.extra['tracking.checkouts']??[]){
    if(c.saleId===sale.fact.id&&c.consent&&c.clickedAt)rows.push({at:String(c.clickedAt),title:'Referral click',detail:esc(c.evidence),hollow:true})
  }
  const source=book.extra.billing?.[0] as {sources:StripeScope[],stripe:StripeReceipt[],references:{reference:{kind:string,saleId:string,evidence:string,occurredAt:string}}[]}|undefined
  for(const {reference:r} of source?.references??[])if(r.kind==='crm'&&r.saleId===sale.fact.id)
    rows.push({at:r.occurredAt,title:'Won in CRM',detail:esc(r.evidence),hollow:true})
  for(const event of source?.stripe??[]){
    const scope=source?.sources.find(s=>s.sourceId===event.sourceId)
    if(!scope||event.conflict)continue
    for(const o of event.observations)if(o.kind==='refund'&&o.status==='failed'&&o.payment&&
      sale.fact.id==='stripe:'+JSON.stringify([scope.account,scope.mode,'payment',o.payment])){
      rows.push({at:o.at,title:'Failed refund',detail:esc(o.id)+' · No change to commission',hollow:true})
    }
  }
  return rows
}

function moneyEvents(book:Book,sale:Sale,now:string){
  const events:Event[]=[]
  let refunded=0
  for(const f of sale.activity.slice().sort((a,b)=>Date.parse(a.occurredAt)-Date.parse(b.occurredAt))){
    if(f.kind==='refund')refunded+=f.cents
    const entries=sale.entries.filter(l=>l.factId===f.id)
    const title={sale:'Payment collected',refund:refunded>=sale.fact.cents?'Refund completed':'Partial refund',dispute:'Dispute opened',won:'Dispute won',lost:'Dispute lost'}[f.kind]
    if(!entries.length)events.push({at:f.occurredAt,title,detail:esc(f.evidence)+' · '+money(f.cents)+' · No commission entry'})
    for(const l of entries){
      const audit=book.extra.commission?.find(row=>row.lineId===l.id)
      const t=book.terms.find(t=>t.id===l.termsId)
      const previous=audit?.previousLineId
      const renewal=f.kind==='sale'&&audit?.firstSaleId&&audit.firstSaleId!==f.id
      const terms=t&&f.kind==='sale'?`<br><a href="${termLink(t.id)}">${esc(f.mode==='shadow'?book.partners.find(p=>p.id===l.partnerId)?.evidence:t.id)} · ${rate(t)}</a><br>Matures ${date(l.maturesAt)}`:''
      events.push({at:l.occurredAt,title:previous?'Commission correction':renewal?'Renewal collected':title,
        detail:esc(l.reason)+' · '+esc(f.evidence)+' · '+money(l.basis)+' basis'+terms+(previous?'<br>Against '+esc(previous):''),delta:l.cents})
      if(l.cents>0&&Date.parse(l.maturesAt)>Date.parse(l.occurredAt)&&Date.parse(l.maturesAt)<=Date.parse(now))
        events.push({at:l.maturesAt,title:'Commission matured',hollow:true,detail:esc(f.evidence)+' · '+esc(l.id)})
    }
  }
  return events
}

function events(book:Book,s:Sale,now:string,index:number){
  const items=observed(book,s)
  for(const c of s.considered){
    const won=s.decision?.claimId===c.id
    const name=book.partners.find(p=>p.id===c.partnerId)?.name
    const badge=won?'Credited':s.decision?.claimId?'Considered, not credited':'Unresolved'
    const compare=s.considered.length>1&&c===s.considered.find(a=>a.id!==s.decision?.claimId)?
      `<br><a href="#compare-${index}" aria-haspopup="dialog">Compare claims</a>`:''
    items.push({at:c.occurredAt,title:kinds[c.kind],detail:(won?'Credited '+c.kind+' · ':'')+esc(c.evidence)+' · '+esc(name??c.partnerId)+compare,badge},...milestones(book,c))
  }
  items.push(...moneyEvents(book,s,now))
  const history=book.extra.decision?.filter(d=>d.saleId===s.fact.id)??[]
  if(history.length>1)for(const h of history)items.push({at:String(h.occurredAt??''),title:'Decision history',detail:esc(h.reason)+' · '+esc(h.evidence??s.fact.evidence)})
  for(const d of s.disputes)items.push({at:String(d.occurredAt),title:'Credit disputed',detail:esc(d.evidence),badge:'Disputed'})
  for(const b of s.batches){
    const snapshot=book.extra['payout.batches']?.find(row=>row.batchId===b.id)
    items.push({at:String(snapshot?.preparedAt??b.cutoff),title:snapshot?'Batch prepared':'Batch cut-off',detail:esc(b.id)})
    for(const r of book.receipts.filter(r=>r.batchId===b.id))items.push({at:r.occurredAt,title:'Batch · '+(r.status==='unknown'?'outcome unknown':r.status),
      detail:esc(r.returnEvidence??r.evidence)+' · '+money(r.cents)+' across the batch'})
  }
  return items.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
}

export function timeline(book:Book,s:Sale,now:string,revision:number,index:number){
  let balance=0
  const rows=events(book,s,now,index).map(e=>{
    balance+=e.delta??0
    const day=e.at&&Number.isFinite(Date.parse(e.at))?`<time datetime="${esc(e.at)}">${new Date(e.at).toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'})}, ${date(e.at)}</time>`:'Undated'
    const amount=e.delta===undefined?e.badge==='Considered, not credited'?'$0.00':'':signed(e.delta)+'<small>Balance '+money(balance)+'</small>'
    return `<li class="${e.hollow?'hollow':''}">${day}<div class="event"><div><h3>${esc(e.title)}</h3><p>${e.detail}</p></div>
      ${e.badge?`<span class="tag ${e.badge==='Credited'?'lemon':'pink'}">${e.badge}</span>`:''}${amount?'<strong>'+amount+'</strong>':''}</div></li>`
  })
  if(rows.length>8)rows.splice(3,rows.length-6,`<li class="fold"><details><summary>Show ${rows.length-6} more events</summary><ol class="timeline">${rows.slice(3,-3).join('')}</ol></details></li>`)
  const end=s.entries.length?`<li><span>Current</span><div class="event"><div><h3>Statement prepared</h3><p>Revision ${revision}</p></div></div></li>
    ${!s.batches.length?`<li class="hollow"><span>${s.fact.mode==='live'?'Not yet':'Separate'}</span><div class="event"><div><h3>Settlement</h3><p>${noBatches}</p></div></div></li>`:''}`:''
  return `<p class="notice">${!s.decision?.claimId?'Unresolved · ':''}${esc(s.decision?.reason??'No decision recorded.')}</p>
    <div class="bar"><span>Evidence · UTC</span><strong>Commission</strong></div><ol class="timeline">${rows.join('')}${end}</ol>`
}
