import type {Book,Context} from '../model.ts'
import { commands, type Report } from '../report/index.ts'
import { date, esc, money, query, row, split } from './frame.ts'
import { link, modes, names, run } from './ledger.ts'
import { leftNote } from './balances.ts'
import { select } from './index-view.ts'

function filters(params:URLSearchParams){
  return Object.fromEntries([...params].filter(([k,v])=>['partnerId','mode','start','end','outcomesThrough'].includes(k)&&v))
}
export function download(book:Book,ctx:Context,params:URLSearchParams){
  const {csv,contentType,mode}=commands['report.export'](book,filters(params),ctx) as {csv:string,contentType:string,mode:string}
  return new Response(csv,{headers:{'Content-Type':contentType,'Content-Disposition':'attachment; filename="commission-'+mode+'.csv"',
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
}
type Cohort = NonNullable<Report['cohort']>

function referralOutcome(r:Cohort['referrals'][number]){
  const stages=[r.qualified?'Qualified':'',r.won?'Won':'',r.firstCustomer?'New across offerings':'']
  const result=r.firstSaleId
    ? 'First payment '+r.firstSaleId+' · Refund '+r.firstRefundStatus
    : r.outcome.replaceAll('_',' ')
  return row(r.claimId,[...stages,result].filter(Boolean).join(' · '))
}

function outcomes(cohort:Cohort,labels:Map<string,string>){
  const {totals,groups,referrals,cutoff,coverage}=cohort
  const label=cohort.mode==='live'?'Named referrals':'Simulated referrals'
  const breakdown=groups.map(g=>{
    const members=referrals.filter(r=>r.programme===g.programme&&r.offering===g.offering&&r.partnerId===g.partnerId)
    return `<details><summary>${esc(g.programme)} · ${esc(g.offering)} · ${esc(labels.get(g.partnerId))}
      <small>${g.firstOfferingCount} of ${g.referralCount} paid · ${g.repeatPaymentCount} repeats · ${money(g.refundedCents)} refunded</small></summary>
      ${g.firstCustomerCount===undefined?'':row('New across offerings',g.firstCustomerCount)}
      ${members.map(referralOutcome).join('')}</details>`
  }).join('')
  return `<h2>${label}</h2>
    <p>Introductions and registrations in the selected period. Outcomes through ${esc(cutoff)} UTC under current credit decisions. Late evidence can change these numbers.</p>
    ${row('Referrals',totals.referralCount)}${row('Qualified',totals.qualifiedCount)}${row('Won in CRM',totals.wonCount)}
    <div class="row" data-metric="firstCustomerCount"><span>First paying customers across offerings</span><strong>${totals.firstCustomerCount??'Withheld'}</strong></div>
    ${totals.firstCustomerCount===undefined?'':row('Of those, first payment partly / fully refunded',totals.partialFirstCustomerRefundCount+' / '+totals.fullFirstCustomerRefundCount)}
    ${row('First payments for an offering',totals.firstOfferingCount)}
    ${row('Repeat payments',totals.repeatPaymentCount)}
    ${row('Attributed sales',totals.attributedSaleCount)}
    ${row('First payments partially refunded',totals.partialFirstRefundCount)}
    ${row('First payments fully refunded',totals.fullFirstRefundCount)}
    ${row('Collected',money(totals.collectedCents))}${row('Refunded',money(totals.refundedCents))}
    ${row('Net basis through outcome cutoff',money(totals.netBasisCents))}
    <p>Only observed payments count. Source completeness is unknown. See the CSV for event references and exclusions.</p>
    ${breakdown}
    ${coverage.excludedReferrals.length?row('Excluded referrals',coverage.excludedReferrals.length):''}`
}

export function reports(book:Book,ctx:Context,params:URLSearchParams){
  const labels=names(book)
  const data=filters(params)
  const report=run(book,ctx,data)
  const {balances:b,coverage,cutoff,lines,receipts}=report
  const mode=modes.find(m=>m===report.mode)!
  const track=params.get('track')
  const sales=report.sales.filter(s=>!track||s.track===track)
  const table=sales.map(s=>{
    const entries=lines.filter(l=>l.saleId===s.saleId&&l.partnerId===s.partnerId&&l.inPeriod)
    const net=entries.reduce((n,l)=>n+l.commissionCents,0)
    const basis=s.basisReconciled?money(s.netBasisCents)+' basis':s.code?s.code==='after_partner_left'?'Paid after its partner left':'Paid after its earning period':'Basis unresolved'
    return `<a class="row" href="${link(s.partnerId,mode,s.saleId)}"><div>${esc(labels.get(s.partnerId))}<small>${esc(report.cohort?s.saleId:book.facts.find(f=>f.id===s.saleId)?.evidence)} · ${esc(s.kind)} · ${date(s.occurredAt)}</small></div><span>${basis}</span><b>${money(net)} ›</b></a>`
  }).join('')
  const form=`<form class="bar panel">${select('mode','Mode',modes,params)}${select('track','Sales and referrals',['','affiliate','agency'],params)}
    <label>From<input type="date" name="start" value="${esc(data.start??'')}"></label><label>Through<input type="date" name="end" value="${esc(data.end??'')}"></label>
    <label>Outcomes through (optional)<input type="date" name="outcomesThrough" value="${esc(data.outcomesThrough??'')}"></label>
    ${data.partnerId?`<input type="hidden" name="partnerId" value="${esc(data.partnerId)}">`:''}<button>Update</button></form>
    <p>Set all three dates to follow a referral cohort beyond the activity period.</p>`
  const referrals=report.claims.filter(c=>c.inPeriod&&(!track||c.track===track)).map(c=>{
    const sale=report.sales.find(s=>s.claimId===c.id)
    return `<a class="row" href="${link(c.partnerId,mode,sale?.saleId)}"><span>${esc(labels.get(c.partnerId))}<small>${esc(c.kind)} · ${date(c.occurredAt)} · ${esc(c.evidence??c.id)}</small></span>${esc(c.stage)} ›</a>`
  }).join('')
  const entries=lines.map(l=>`<a class="row" href="${link(l.partnerId,mode,l.saleId)}"><span>${esc(labels.get(l.partnerId))} · ${l.kind} · ${date(l.occurredAt)} · ${l.maturity}</span>${money(l.commissionCents)}</a>`).join('')
  const batches=receipts.map(r=>`<a class="row" href="${query('/app/payouts',{batch:r.batchId})}">${esc(r.batchId)} · ${r.status==='unknown'?'Outcome unknown':r.status} <b>${money(r.cents)}</b></a>`).join('')
  return split(`<h1>Reports</h1><p class="lead">${mode} · USD · Cut-off ${esc(cutoff)} UTC</p>${form}
    ${report.cohort?outcomes(report.cohort,labels):''}
    <h2>Attributed sales</h2>${table||'<p>No sales for these filters.</p>'}
    <h2>Referrals</h2><p>Claims are shared across modes. Only sales in this mode count toward commission.</p>${referrals||'<p>No claims for these filters.</p>'}
    <h2>Entries through cut-off · All tracks</h2>${entries||'<p>No commission entries.</p>'}${batches}
    <h2>Source coverage</h2>${Object.entries(coverage.observed).map(([k,v])=>row(k,v)).join('')}
    ${coverage.intervals.map(i=>row(i.source,i.start+' – '+i.end)).join('')||'<p>No coverage intervals supplied. Completeness is unknown.</p>'}
    ${report.exceptions.map(e=>row(e.recordId,e.code.replaceAll('_',' '))).join('')}`,
    `<section class="panel"><h2>All tracks</h2><p>${mode} · Selected period</p>
    ${row('Sales with recorded credit',report.totals.saleCount)}${row('Reconciled net basis',money(report.totals.netBasisCents))}
    ${row('Net commission',money(report.totals.netCommissionCents))}
    <p>Through cut-off</p>${row('Matured',money(b.maturedCents))}${row('On hold',money(b.heldCents))}
    ${row('Recorded settlements',money(b.settledCents))}${row('Outstanding balance',money(b.pendingCents))}${leftNote(book,report)}
    <a class="button" download href="${query('/app/report.csv',data)}">Download CSV · All tracks</a></section>`)
}
