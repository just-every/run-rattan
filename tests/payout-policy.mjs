import assert from 'node:assert/strict'
import {companyStore} from './computer.mjs'
import {autonomousPolicy} from './agent-signing.mjs'

const operation='payout.record_receipts'
const recorder={scope:'rattan:payout:manage',act:{sub:'recorder',name:'Finance records',specialist:'partnerships'}}
const code=r=>r._meta?.['com.runeditrun/error']?.code??r.status
const decision=r=>r._meta?.['com.runeditrun/decision']
const money=r=>decision(r)?.classes.find(c=>c.class==='money')
const usd=amount=>({amount,currency:'USD'})
const now=()=>new Date().toISOString()
const event=(id,cents,fields={})=>({id,batchId:'close',status:'settled',cents,evidence:'finance/'+id,occurredAt:now(),...fields})

function policy(action,limits={max:usd(5000)}) {
  const document=autonomousPolicy()
  document.reviewers=['role:owner']
  document.rules.push({id:'outside',class:'money',agent:'recorder',do:'blocked'},
    {id:'within',class:'money',agent:'recorder',seed:'rattan',do:action,...limits,
      ...(action==='approval'?{approver:['role:owner'],wait:'PT1H'}:{})})
  return document
}

async function close(t) {
  const s=await companyStore(t)
  await s.adopt(autonomousPolicy())
  let revision=0
  const write=async(name,data)=>{
    const r=await s.tool(name,{data,revision,idempotency_key:crypto.randomUUID()})
    assert.ok(r.structuredContent,name+' '+code(r))
    revision=r.structuredContent.revision
    return r.structuredContent.result
  }
  const partnerId='agency',actor='referrals@example.test'
  const subject={customer:'buyer',offering:'Annual'}
  await write('programme.publish',{id:'terms',programme:'Agency',track:'agency',offering:subject.offering,
    effectiveAt:'2026-01-01',windowDays:90,holdDays:0,renewalDays:0,rateBps:5000,bounty:0,minimum:0,
    disclosure:'We may earn a commission.',precedence:'introduction',bountyRefund:'full',
    eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',
    adjustmentRule:'carry-forward',promotion:'Use current programme facts.'})
  await write('partner.set_membership',{id:partnerId,name:'Test agency',termsId:'terms',
    acceptedAt:'2026-02-01T00:00:00Z',contacts:[{email:actor,role:'sales'}],evidence:'agreement'})
  await write('claim.record',{id:'intro',partnerId,actor,...subject,kind:'introduction',
    occurredAt:'2026-02-02T00:00:00Z',evidence:'crm/intro'})
  const sale={id:'sale',saleId:'sale',kind:'sale',mode:'live',...subject,
    cents:3000,occurredAt:'2026-02-03T00:00:00Z',evidence:'billing/sale'}
  await write('source.reconcile',{facts:[sale]})
  await write('claim.resolve',{saleId:sale.id})
  await write('commission.reconcile',{})
  const batch=await write('payout.prepare',{id:'close',mode:'live',partnerId,cutoff:'2026-03-01'})
  assert.deepEqual([batch.cents,batch.lines[0].cents,batch.lines[0].basis],[1500,1500,3000])
  const args=data=>({data,revision,idempotency_key:crypto.randomUUID()})
  const record=async(call,state)=>{
    const reply=await s.tool(operation,call,recorder,undefined,state)
    if(reply.structuredContent)revision=Math.max(revision,reply.structuredContent.revision)
    return reply
  }
  const shadow=()=>write('source.reconcile',{facts:[{...sale,id:'comparison',saleId:'comparison',
    mode:'shadow',cents:12000,evidence:'archive/comparison'}]})
  return {s,write,args,record,shadow,batch}
}

export async function reservations(s) {
  const {results}=await s.env.DB.prepare("SELECT classes FROM agent_door_usage WHERE agent='recorder' ORDER BY rowid").all()
  return results.map(row=>JSON.parse(row.classes))
}

async function usage(s) {
  return (await reservations(s)).map(classes=>classes.find(c=>c.class==='money').facts.measure)
}

export {operation,recorder,code,decision,money,usd,event,policy,close,usage}
