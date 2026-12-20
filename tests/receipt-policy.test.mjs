import assert from 'node:assert/strict'
import {test} from 'node:test'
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

test('USD 50 policy sees the same USD 15 close before and after a USD 120 shadow sale',async t=>{
  const {s,shadow,args,record,write}=await close(t)
  await s.adopt(policy('approval'))
  const data=event('complete',1500)
  const before=await record(args(data))
  await shadow()
  const after=await record(args(data))
  assert.deepEqual([before,after].map(r=>[money(r)?.facts.measure,decision(r)?.disposition]),
    [[1500,'approval'],[1500,'approval']])
  await s.adopt(policy('review'))
  const call=args(data)
  const result=await record(call)
  assert.deepEqual(money(result).facts,{measure:1500,currency:'USD',counterparty:'known'})
  assert.ok(result._meta['com.runeditrun/review'].id)
  assert.equal(result.structuredContent.result.settledCents,1500)
  await s.reopen()
  assert.deepEqual((await record(call)).structuredContent,result.structuredContent)
  const live=await write('report.run',{mode:'live'})
  const shadowReport=await write('report.run',{mode:'shadow'})
  assert.deepEqual([live.balances.settledCents,shadowReport.balances.settledCents],[1500,0])
  assert.deepEqual(shadowReport.facts.map(row=>row.cents),[12000])
  assert.deepEqual(live.receipts.map(row=>row.id),['complete'])
  assert.deepEqual(await usage(s),[1500])
  // Optionally exercise an offline code rollback and return on the same local D1.
  const baseline=process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_BASE_WORKER
  if(baseline){
    for(const build of [baseline,undefined]){
      await s.reopen(build)
      const observed=await s.tool('report.run',{data:{mode:'live'}})
      assert.equal(observed.structuredContent.revision,result.structuredContent.revision)
      assert.deepEqual(observed.structuredContent.result.receipts,live.receipts)
      assert.deepEqual(await usage(s),[1500])
    }
  }
})

async function usage(s) {
  const {results}=await s.env.DB.prepare("SELECT classes FROM agent_door_usage WHERE agent='recorder'").all()
  return results.map(row=>JSON.parse(row.classes).find(c=>c.class==='money').facts.measure)
}

test('partial evidence cannot split the batch limit and only admitted calls use the elected daily allowance',async t=>{
  const {s,args,record,write}=await close(t)
  const evidence='journal/1'
  const submitted=args(event('submitted',1000,{evidence,status:'submitted'}))
  for(const max of [usd(1499),{amount:5000,currency:'EUR'}]){
    await s.adopt(policy('autonomous',{max}))
    const blocked=await record(submitted)
    assert.equal(code(blocked),'policy_blocked')
    assert.equal(money(blocked).facts.measure,1500)
  }
  await s.adopt(policy('autonomous',{max:usd(1500),max_per_day:usd(3000)}))
  const first=await record(submitted)
  assert.equal(first.structuredContent.result.pendingTransfer.cents,1000)
  assert.deepEqual((await record(submitted)).structuredContent,first.structuredContent)
  const partial=args(event('partial',400,{evidence,feeCents:25}))
  assert.equal(code(await record({...partial,idempotency_key:submitted.idempotency_key})),'idempotency_conflict')
  const second=await record(partial)
  const statement=second.structuredContent.result
  assert.deepEqual([statement.settledCents,statement.netSettledCents,statement.pendingTransfer.cents,
    statement.outstandingCents],[400,375,600,1100])
  const next=data=>record(args(data))
  for(const data of [event('cumulative',1000,{evidence}),event('other',600),
    {...partial.data,id:'copied'},{...partial.data,feeCents:26}]){
    assert.equal(code(await next(data)),'invalid_arguments')
  }
  const rest=event('rest',600,{evidence})
  assert.equal(code(await next(rest)),'policy_blocked')
  assert.deepEqual(await usage(s),[1500,1500])
  const read=await write('report.run',{mode:'live'})
  assert.equal(read.balances.settledCents,400)
  await s.adopt(policy('review',{max_per_day:usd(4500)}))
  const reviewed=await next(rest)
  assert.ok(reviewed._meta['com.runeditrun/review'].id)
  assert.deepEqual([reviewed.structuredContent.result.settledCents,reviewed.structuredContent.result.pendingTransfer],[1000,null])
  assert.deepEqual(await usage(s),[1500,1500,1500])
})

test('approval is specific to the original batch state, even for an unquantified outcome',async t=>{
  const {s,args,record,write,batch}=await close(t)
  await s.adopt(policy('approval'))
  const hold=async call=>{
    const pending=await record(call)
    assert.equal(pending.resultType,'input_required')
    const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
    const owner={cookie:s.cookie}
    const {approval}=await (await s.send(path,undefined,owner)).json()
    assert.equal(approval.summary.target.id,'close')
    const {target,items,payee}=approval.summary
    assert.equal(approval.tool,'rattan.'+operation)
    assert.equal(payee,undefined)
    assert.ok(target.name.includes(batch.mode) && target.name.includes(String(batch.cents)) &&
      target.name.includes(batch.currency))
    assert.deepEqual(items.slice(1,3),[call.data.id,call.data.status])
    assert.equal(parseInt(items[3],10),call.data.cents)
    assert.equal(approval.classes.find(c=>c.class==='money').facts.measure,1500)
    assert.ok(!JSON.stringify(approval.summary).includes(call.data.evidence))
    const {revision,summary_sha256}=approval
    return {
      label:target.name,
      approve:async()=> (await (await s.send(path+'/approve',{revision,summary_sha256},owner)).json()).approval,
      resume:()=>record(call,pending.requestState),
    }
  }
  const replaced=await hold(args(event('before-replacement',1500)))
  await s.env.DB.prepare(`UPDATE rattan_revisions SET body=json_set(body,'$.batches[0].cutoff','2026-03-02T00:00:00.000Z')
    WHERE revision=(SELECT MAX(revision) FROM rattan_revisions)`).run()
  assert.equal((await replaced.approve()).code,'approval_evidence_changed')
  const pending=await hold(args(event('unknown',0,{status:'unknown'})))
  const competing=await hold(args(event('alternative',1500)))
  assert.notEqual(replaced.label,pending.label)
  assert.equal(pending.label,competing.label)
  assert.deepEqual(await usage(s),[])
  await s.reopen()
  assert.equal((await pending.approve()).state,'executed')
  const saved=await pending.resume()
  assert.equal(saved.structuredContent.result.pendingTransfer.cents,null)
  assert.equal(saved.structuredContent.result.settledCents,0)
  const refused=await competing.approve()
  assert.deepEqual([refused.state,refused.code],['refused','approval_evidence_changed'])
  assert.deepEqual((await pending.resume()).structuredContent,saved.structuredContent)
  assert.deepEqual(await usage(s),[1500])
  const statement=await write('payout.export',{id:'close'})
  assert.deepEqual(statement.receipts.map(row=>row.id),['unknown'])
})

test('a competing recording wins at most once and replay still requires current authority',async t=>{
  const {s,args,record,write}=await close(t)
  await s.adopt(policy('review'))
  const one=args(event('settlement',1500))
  const two=args({...one.data,id:'competing'})
  const results=await Promise.all([record(one),record(two)])
  const index=results.findIndex(r=>r.structuredContent)
  assert.ok(index>=0)
  assert.equal(code(results[1-index]),'revision_conflict')
  const winner=[one,two][index]
  const review=r=>r._meta['com.runeditrun/review'].id
  assert.equal(review(await record(winner)),review(results[index]))
  const report=await write('report.run',{mode:'live'})
  assert.deepEqual(report.receipts.map(row=>row.id),[winner.data.id])
  assert.deepEqual(await usage(s),[1500])
  assert.equal(code(await s.tool(operation,winner,{...recorder,scope:''})),403)
  await s.adopt(policy('review'),{paused:true})
  assert.equal(code(await record(winner)),'agents_paused')
  await s.adopt(policy('review'),{revoked:{agents:[],consents:['consent']}})
  assert.equal(code(await record(winner)),401)
  await s.adopt(policy('review'))
  await s.roster(null,true)
  assert.equal(code(await record(winner)),401)
})

test('missing, inconsistent or ambiguous evidence fails before approval or daily reservation',async t=>{
  const {s,args,record}=await close(t)
  await s.adopt(policy('approval'))
  const data=event('settlement',1500)
  const invalid=async(input,label)=>{
    const result=await record(args(input))
    assert.equal(code(result),'invalid_arguments',label)
    assert.equal(money(result),undefined,label)
    assert.equal(result._meta['com.runeditrun/approval'],undefined,label)
  }
  for(const change of [{batchId:'missing'},{id:' '},{evidence:' '},{status:'paid'},{mode:'shadow'},
    {cents:0},{cents:'1'},{cents:1.5},{cents:1501},{cents:Number.MAX_SAFE_INTEGER+1},
    {currency:'EUR'},{feeCents:1501},{occurredAt:'2026-01-01'},{facts:[]}]){
    await invalid({...data,...change},JSON.stringify(change))
  }
  const db=s.env.DB
  const {revision,body}=await db.prepare('SELECT revision,body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  const replace=book=>db.prepare('UPDATE rattan_revisions SET body=? WHERE revision=?').bind(JSON.stringify(book),revision).run()
  for(const [label,alter] of Object.entries({
    'ambiguous ID':b=>b.batches.push({...b.batches[0],mode:'shadow'}),
    'missing preparation':b=>delete b.extra['payout.batches'],
    'duplicate snapshot':b=>b.extra['payout.batches'].push(b.extra['payout.batches'][0]),
    'different allocation':b=>b.extra['payout.batches'][0].rows[0].payableCents--,
    'wrong total':b=>b.batches[0].cents++,
    'foreign book':b=>b.lines[0].mode='shadow',
    'mixed currency':b=>b.terms[0].currency='EUR',
    'missing line':b=>b.lines=[],
    'duplicate line':b=>b.lines.push(b.lines[0]),
    'missing source':b=>b.facts=[],
    'conflicting source':b=>b.facts[0].evidence='another',
    'ambiguous source':b=>b.facts.push(b.facts[0]),
  })){
    const book=JSON.parse(body)
    alter(book)
    await replace(book)
    await invalid(data,label)
  }
  await replace(JSON.parse(body))
  assert.deepEqual(await usage(s),[])
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM agent_door_approvals').first('n'),0)
  assert.equal((await s.tool('workspace.revision')).structuredContent.revision,revision)
})

test('replacing a batch at the same revision after policy admission cannot commit a receipt',async t=>{
  const {s,args,record}=await close(t)
  await s.adopt(policy('review'))
  // A synthetic store replacement after classification and before native execution.
  await s.env.DB.prepare(`CREATE TRIGGER replace_batch AFTER INSERT ON agent_door_usage
    WHEN NEW.agent='recorder' BEGIN
      UPDATE rattan_revisions SET body=json_set(body,'$.batches[0].cutoff','2026-03-02T00:00:00.000Z')
      WHERE revision=(SELECT MAX(revision) FROM rattan_revisions);
    END`).run()
  const call=args(event('payment',1500))
  const result=await record(call)
  assert.equal(money(result).facts.measure,1500)
  assert.equal(code(result),'revision_conflict')
  const row=await s.env.DB.prepare('SELECT revision,body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  assert.equal(row.revision,call.revision)
  assert.equal(JSON.parse(row.body).batches[0].cutoff,'2026-03-02T00:00:00.000Z')
  assert.deepEqual(JSON.parse(row.body).receipts,[])
  assert.deepEqual(await usage(s),[])
})
