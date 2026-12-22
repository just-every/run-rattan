import type { History } from '../payout/ledger.ts'
import { isCompany } from '../access.ts'
import type { ClassId, ClassAndFacts } from '../../modules/agent-door/index.ts'
import type { Book, Context, Data } from '../model.ts'
import type { Rows } from '../migration/rows.ts'

const read = new Set(['draft.read','workspace.revision','workspace.read','programme.read','programme.preview','partner.read','portal.preview',
  'portal.read_partner_view','partner.record_acceptance','claim.explain','claim.disputes','claim.read_crm','source.inspect','commission.explain','commission.preview',
  'report.run','report.export','report.recruitment','report.pipeline','handoff.cases'])
const groups:Record<string,number[]>={
  workspace:[11],draft:[1],programme:[1],partner:[2],portal:[3,11],tracking:[4],claim:[5,6],
  source:[7],commission:[8,9],payout:[10],report:[11],migration:[12],handoff:[13],
}
const additional:Record<string,ClassId[]>={
  'programme.publish':['money','commitment','live'], 'partner.invite':['external','access'],
  'partner.set_membership':['access','commitment'],
  'portal.publish_material':['external','live'], 'tracking.inspect':['money','live'],'tracking.observe':['live'],'tracking.issue':['live'], 'tracking.map_code':['live'],
  'claim.record':['live','commitment'], 'claim.link_crm':['external','live'], 'claim.resolve':['money','live'],
  'claim.record_dispute':['live'], 'source.configure':['security','live'],
  'source.reconcile':['money','live'], 'commission.reconcile':['money','live'], 'payout.prepare':['money'],
  'payout.record_receipts':['money'],
  'migration.apply':['money','access'], 'migration.activate':['live','money'],
  'migration.rollback':['live','destructive'], 'handoff.assign':['gated','external','commitment'], 'handoff.sync':['external'],
}
export function describe(name:string) {
  const area=name.split('.')[0]
  const readOnly=read.has(name)
  if(name==='workspace.revision')return {area,readOnly,classes:['standard'] as ClassId[],clauses:['PARTNER-AGENT-001']}
  const classes:ClassId[]=[...new Set<ClassId>(['sensitive',...additional[name]??[]])]
  if(name==='claim.disputes')return {area,readOnly,classes,clauses:['PARTNER-AGENT-001','PARTNER-006']}
  if(name==='report.pipeline')return {area,readOnly,classes,clauses:['PARTNER-AGENT-001','PARTNER-005','PARTNER-006','PARTNER-011']}
  if(name==='report.recruitment')return {area,readOnly,classes,clauses:['PARTNER-AGENT-001','PARTNER-002','PARTNER-005','PARTNER-011']}
  // Inspection keeps a keyed decision and summary but changes no programme record.
  if (!readOnly && name!=='payout.export' && classes.length===1) classes.push('standard')
  if(name==='claim.reconcile_shadow')return {area,readOnly,classes,clauses:['PARTNER-AGENT-001','PARTNER-005','PARTNER-006','PARTNER-008','PARTNER-009']}
  return {area,readOnly,classes,clauses:['PARTNER-AGENT-001',...groups[area].map(n=>'PARTNER-'+String(n).padStart(3,'0'))]}
}

export const rosterMeasure = (book: Book) => Math.max(1, book.partners.length)

export function facts(classes:ClassId[],data:Data,book:Book,context:Context,payout?:History):ClassAndFacts[] {
  // A partner's read or referral cannot disclose company balances or roster size.
  const company=isCompany(context)
  // A receipt concerns the whole verified preparation, even
  // when only part remains outstanding or nothing is available to submit.
  const measure=company?(payout?payout.batch.cents:companyExposure(data,book)):0
  const records=company?rosterMeasure(book):1
  return classes.map(risk=>{
    switch(risk){
      case 'money':case 'commitment':return {class:risk,facts:{measure,currency:'USD',counterparty:'known'}}
      case 'external':return {class:risk,facts:{measure:1,counterparty:'public'}}
      case 'gated':return {class:risk,facts:{measure:1,provider:'partner',step:'reserved contribution'}}
      case 'access':return {class:risk,facts:{measure:1,direction:'widens'}}
      case 'live':return {class:risk,facts:{measure:1,service:'partner programme'}}
      case 'security':return {class:risk,facts:{measure:1,setting:'billing source'}}
      case 'sensitive':return {class:risk,facts:{measure:records,kind:'partner records'}}
      default:return {class:risk,facts:{measure:1}}
    }
  })
}

function companyExposure(data:Data,book:Book) {
  const batch=book.batches.find(b=>b.id===data.batchId)
  const totals=[...book.lines,...book.facts].filter(l=>!data.mode||l.mode===data.mode)
  const amount=Number(batch?.cents??0)
  const exposure=[...totals,...[data.facts,data.corrections].flatMap(rows=>Array.isArray(rows)?rows:[])]
  // A move is worth the commission it carries, whatever the live book holds today.
  const moving=book.extra.migration?.find(row=>row.id===data.migrationId)?.rows as Rows|undefined
  if(moving)exposure.push(...moving.entries)
  const exposureCents=exposure.reduce((sum:number,f)=>sum+Math.abs(Number(f?.cents??0)),0)
  return Math.max(Math.abs(amount),Math.abs(Number(data.cents??0)),Math.abs(Number(data.bounty??0)),exposureCents)
}
