import type { Book, Context, Fact, Partner } from '../model.ts'
import { correctedAmounts } from '../billing/corrections.ts'
import { wentBack } from '../migration/went-back.ts'
import { commands, type Report } from '../report/index.ts'
import { query } from './frame.ts'
import { balances } from './balances.ts'

export type Mode=Fact['mode']
export const modes:Mode[]=['live','shadow','test']
export const link=(partner:string,mode:Mode,sale?:string)=>query('/app',{partner,mode,...sale?{sale}:{}})
export const run=(book:Book,ctx:Context,params:Record<string,string>)=>commands['report.run'](book,params,ctx) as Report

// Prefix colliding names because native selects collapse whitespace and can truncate long labels.
export function names(book:Book){
  const key=(p:Partner)=>p.name.normalize().trim().replace(/\s+/g,' ')
  const seen=new Set<string>(),duplicates=new Set<string>()
  for(const p of book.partners){
    if(seen.has(key(p)))duplicates.add(key(p))
    seen.add(key(p))
  }
  return new Map(book.partners.map(p=>[p.id,duplicates.has(key(p))?p.id+' · '+p.name:p.name]))
}

export function ledger(book:Book,ctx:Context,mode:Mode){
  const report=run(book,ctx,{mode})
  const shadow=mode==='shadow'?{
    previous:correctedAmounts(book),
    sales:new Map(report.sales.map(s=>[s.saleId,s]))
  }:undefined
  const claims=new Map(book.claims.map(c=>[c.id,c]))
  const decisions=new Map(book.decisions.map(d=>[d.saleId,d]))
  const verified=new Set(report.lines.map(l=>l.id))
  const lines=book.lines.filter(l=>l.mode===mode&&verified.has(l.id))
  const facts=book.facts.filter(f=>f.mode===mode&&Date.parse(f.occurredAt)<=Date.parse(ctx.now))
  const sales=facts.filter(f=>f.kind==='sale').map(fact=>{
    const decision=decisions.get(fact.id)
    const entries=lines.filter(l=>l.saleId===fact.id)
    const ids=new Set([...(decision?.considered??[]),...entries.map(l=>l.claimId)])
    if(decision?.claimId)ids.add(decision.claimId)
    const considered=[...ids].flatMap(id=>claims.get(id)??[])
    const activity=facts.filter(f=>f.saleId===fact.id)
    const disputes=(book.extra['decision.disputes']??[]).filter(d=>d.saleId===fact.id)
    const contested=disputes.length>0||activity.some(f=>f.kind==='dispute'||f.kind==='lost')
    const last=Math.max(...activity.map(f=>Date.parse(f.occurredAt)),...disputes.map(d=>Date.parse(String(d.occurredAt))))
    return {fact,decision,entries,considered,activity,disputes,contested,last}
  }).sort((a,b)=>b.last-a.last)
  const labels=names(book)
  const rows=report.byPartner.map(result=>{
    const partner=book.partners.find(p=>p.id===result.partnerId)!
    const id=partner.id
    const terms=book.terms.find(t=>t.id===partner.termsId)
    const relevant=sales.filter(s=>s.considered.some(c=>c.partnerId===id)||s.entries.some(l=>l.partnerId===id))
    const groups=relevant.map(s=>{
      const entries=s.entries.filter(l=>l.partnerId===id)
      const credited=s.fact.cents>0&&s.considered.some(c=>c.partnerId===id&&c.id===s.decision?.claimId)
      const batches=report.batches.filter(b=>b.partnerId===id&&entries.some(l=>b.lineIds.includes(l.id)))
      const due=entries.reduce((n,l)=>n+l.cents,0)
      const settled=batches.length>0&&batches.every(b=>b.reconciled&&b.cents!==null&&b.cents>0&&b.reconciledSettledCents===b.cents)
        &&entries.every(l=>batches.some(b=>b.lineIds.includes(l.id)))
      // Current refund evidence can change before the next commission posting.
      const refunds=shadow&&credited?s.activity.filter(f=>f.kind==='refund')
        .sort((a,b)=>Date.parse(a.occurredAt)-Date.parse(b.occurredAt))
        .map(fact=>({fact,previous:shadow.previous.get(fact.id)?.at(-1)})):[]
      const reported=shadow?.sales.get(s.fact.id)
      // A payment that rightly earned nothing has no commission to reconcile.
      const shadowRefunds=refunds.length?{refunds,basisCents:reported?.basisReconciled?reported.netBasisCents:undefined,unearned:reported?.code}:null
      return {...s,entries,credited,batches,due,settled,shadowRefunds}
    })
    const totals={...balances({totals:result,balances:result.balances}),back:mode==='live'&&wentBack(book,id)}
    const status=groups.some(s=>s.contested)?'Disputed':groups.some(s=>!s.decision?.claimId)?'Review':
      totals.back&&totals.due>0?'Old tool pays':totals.held>0?'On hold':totals.due>0?'Outstanding':totals.due<0?'Credit':'Nothing due'
    return {partner,mode,label:labels.get(id)!,terms,totals,groups,status,count:groups.filter(s=>s.credited).length,
      batches:book.batches.filter(b=>b.mode===mode&&b.partnerId===id)}
  })
  return {report,rows}
}

export type Statement=ReturnType<typeof ledger>['rows'][number]
export type Sale=Statement['groups'][number]
