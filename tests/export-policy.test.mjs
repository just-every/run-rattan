import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computers} from './computer.mjs'
import {recorder,code,decision,money,usd,event,policy,close,usage} from './payout-policy.mjs'

const operation='payout.export'
const review=r=>r._meta?.['com.runeditrun/review']?.id
const inspect=(s,call,state)=>s.tool(operation,call,recorder,undefined,state)
const batch={id:'close'}

async function hold(s,call) {
  const pending=await inspect(s,call)
  assert.equal(pending.resultType,'input_required')
  const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
  const owner={cookie:s.cookie}
  const {approval}=await (await s.send(path,undefined,owner)).json()
  const {revision,summary_sha256}=approval
  return {
    approval,
    approve:async()=> (await (await s.send(path+'/approve',{revision,summary_sha256},owner)).json()).approval,
    resume:()=>inspect(s,call,pending.requestState),
  }
}

test('export approval follows one preparation across a shadow sale, a stale hold and restart',async t=>{
  const {s,shadow,args,batch:prepared}=await close(t)
  await s.adopt(policy('approval'))
  const before=await hold(s,args(batch))
  await shadow()
  const after=await hold(s,args(batch))
  for(const {approval} of [before,after]){
    assert.equal(approval.tool,'rattan.payout.export')
    assert.equal(approval.classes.find(c=>c.class==='money').facts.measure,1500)
    const {target,items,payee}=approval.summary
    assert.equal(target.id,batch.id)
    assert.ok([prepared.mode,prepared.currency,String(prepared.cents)].every(value=>target.name.includes(value)))
    assert.ok(items[0].trim())
    assert.equal(payee,undefined)
    assert.doesNotMatch(JSON.stringify(approval.summary),/billing|archive|@|buyer|agency/)
  }
  assert.deepEqual(before.approval.summary,after.approval.summary)
  assert.equal((await before.approve()).code,'approval_evidence_changed')
  // Replace both the preparation and its later copy. Both are consistent,
  // but the evidence approved at this same revision and amount has changed.
  await s.env.DB.prepare(`UPDATE rattan_revisions SET body=json_set(body,'$.batches[0].cutoff','2026-03-02T00:00:00.000Z')
    WHERE json_extract(body,'$.batches[0].id')='close'`).run()
  assert.equal((await after.approve()).code,'approval_evidence_changed')
  const request=args(batch)
  const fresh=await hold(s,request)
  assert.notEqual(after.approval.summary.target.name,fresh.approval.summary.target.name)
  assert.deepEqual(await usage(s),[])
  await s.reopen()
  assert.equal((await fresh.approve()).state,'executed')
  const result=await fresh.resume()
  const statement=result.structuredContent.result
  assert.equal(statement.cutoff,'2026-03-02T00:00:00.000Z')
  assert.equal(result.structuredContent.revision,request.revision)
  assert.equal((await s.tool('workspace.revision')).structuredContent.revision,request.revision)
  assert.deepEqual([statement.status,statement.settledCents,statement.receipts],['prepared',0,[]])
  assert.deepEqual((await fresh.resume()).structuredContent,result.structuredContent)
  assert.deepEqual(await usage(s),[1500])
})

test('only the full USD batch passes the exact limit, with independent sensitive and external decisions',async t=>{
  const {s,args,shadow,write}=await close(t)
  await shadow()
  const call=args(batch)
  for(const limits of [{max:usd(1499)},{max_per_day:usd(1499)},{max:{amount:1500,currency:'EUR'}}]){
    await s.adopt(policy('autonomous',limits))
    const blocked=await inspect(s,call)
    assert.equal(code(blocked),'policy_blocked')
    assert.deepEqual(money(blocked).facts,{measure:1500,currency:'USD',counterparty:'known'})
  }
  for(const risk of ['sensitive','external']){
    const document=policy('autonomous')
    document.rules.push({id:'restrict',class:risk,do:'blocked'})
    await s.adopt(document)
    assert.equal(code(await inspect(s,call)),'policy_blocked')
  }
  assert.deepEqual(await usage(s),[])
  await s.adopt(policy('review',{max:usd(1500),max_per_day:usd(3000)}))
  const attempts=await Promise.all([inspect(s,call),inspect(s,call)])
  const first=attempts.find(r=>r.structuredContent)
  assert.ok(first&&review(first))
  for(const result of attempts){
    if(result.structuredContent)assert.equal(review(result),review(first))
    else assert.equal(code(result),'call_in_progress')
  }
  assert.deepEqual(decision(first).classes.find(c=>c.class==='external').facts,{measure:1,counterparty:'public'})
  assert.deepEqual(decision(first).classes.find(c=>c.class==='sensitive').facts,{measure:1,kind:'partner records'})
  assert.equal(first.structuredContent.revision,call.revision)
  const statement=first.structuredContent.result
  assert.deepEqual([statement.id,statement.partnerId,statement.mode,statement.cents,statement.status,
    statement.outstandingCents,statement.settledCents,statement.receipts],['close','agency','live',1500,'prepared',1500,0,[]])
  assert.doesNotMatch(JSON.stringify(statement),/comparison|12000/)
  assert.equal(code(await inspect(s,{...call,data:{id:'other'}})),'idempotency_conflict')
  await s.reopen()
  const replay=await inspect(s,call)
  assert.equal(review(replay),review(first))
  assert.deepEqual(replay.structuredContent,first.structuredContent)
  const {reviews}=await (await s.send('/agents/api/reviews',undefined,{cookie:s.cookie})).json()
  assert.equal(reviews.length,1)
  const target=reviews[0].summary.target
  assert.equal(target.id,statement.id)
  assert.ok([statement.mode,statement.currency,String(statement.cents)].every(value=>target.name.includes(value)))
  assert.ok(review(await inspect(s,args(batch))))
  assert.equal(code(await inspect(s,args(batch))),'policy_blocked')
  assert.deepEqual(await usage(s),[1500,1500])
  assert.deepEqual((await write('workspace.read',{})).batches,['close'])
})

test('an exported instruction stays unpaid until verified events, and partial settlement never shrinks exposure',async t=>{
  const {s,args,write,record,shadow}=await close(t)
  await shadow()
  await s.adopt(policy('autonomous',{max:usd(1500)}))
  const call=args(batch)
  const original=await inspect(s,call)
  const prepared=original.structuredContent.result
  assert.equal(prepared.availableToSubmitCents,1500)
  assert.deepEqual((await write('report.run',{mode:'live'})).receipts,[])
  const evidence='synthetic/attempt'
  const submitted=args(event('sent',prepared.cents,{evidence,status:'submitted'}))
  const pending=await record(submitted)
  assert.equal(pending.structuredContent.result.pendingTransfer.cents,1500)
  const payment=args(event('partial',400,{evidence,feeCents:25}))
  const partial=await record(payment)
  await s.reopen()
  assert.deepEqual((await record(payment)).structuredContent,partial.structuredContent)
  assert.deepEqual((await inspect(s,call)).structuredContent,original.structuredContent)
  const next=await inspect(s,args(batch))
  const statement=next.structuredContent.result
  assert.equal(money(next).facts.measure,1500)
  assert.deepEqual([statement.settledCents,statement.netSettledCents,statement.outstandingCents,
    statement.pendingTransfer.cents,statement.availableToSubmitCents],[400,375,1100,1100,0])
  const rest=args(event('remainder',1100,{evidence,feeCents:0}))
  const settled=await record(rest)
  assert.deepEqual((await record(rest)).structuredContent,settled.structuredContent)
  const last=await inspect(s,args(batch))
  assert.equal(money(last).facts.measure,1500)
  assert.equal(last.structuredContent.result.outstandingCents,0)
  const live=await write('report.run',{mode:'live'})
  assert.deepEqual(live.receipts.map(r=>r.id),['sent','partial','remainder'])
  assert.equal(live.balances.settledCents,1500)
  assert.equal((await write('report.run',{mode:'shadow'})).balances.settledCents,0)
  assert.deepEqual(await usage(s),Array(6).fill(1500))
})

test('mode and holds stay on their own statement even when nothing can be submitted',async t=>{
  const {s,args,write,shadow}=await close(t)
  await shadow()
  await write('claim.resolve',{saleId:'comparison'})
  await write('commission.reconcile',{})
  const prepare=(id,mode)=>write('payout.prepare',{id,mode,partnerId:'agency',cutoff:'2026-03-01'})
  await prepare('archive','shadow')
  await prepare('empty','test')
  await write('source.reconcile',{facts:[{id:'refund',kind:'refund',saleId:'sale',mode:'live',
    customer:'buyer',offering:'Annual',cents:500,occurredAt:'2026-02-06T00:00:00Z',evidence:'billing/refund'}]})
  await s.adopt(policy('autonomous',{max:usd(6000)}))
  for(const [id,mode,cents] of [['archive','shadow',6000],['empty','test',0],['close','live',1500]]){
    const result=await inspect(s,args({id}))
    assert.equal(money(result).facts.measure,cents)
    const statement=result.structuredContent.result
    assert.deepEqual([statement.id,statement.mode,statement.cents,statement.availableToSubmitCents],
      [id,mode,cents,0])
    if(mode==='live')assert.equal(statement.stale,true)
  }
})

test('invalid selectors, ambiguous preparation and inconsistent history cannot be approved or counted',async t=>{
  const {s,args,write}=await close(t)
  await write('payout.record_receipts',event('partial',400))
  await s.adopt(policy('approval'))
  const invalid=async(data,label)=>{
    const r=await inspect(s,args(data))
    assert.equal(code(r),'invalid_arguments',label)
    assert.equal(money(r),undefined,label)
    assert.equal(r.structuredContent,undefined,label)
    assert.equal(r._meta['com.runeditrun/approval'],undefined,label)
  }
  for(const data of [{},{batchId:'close'},{id:' '},{id:123},{id:'missing'},{id:'partial'},
    {...batch,batchId:'close'},{...batch,mode:'live'},{...batch,cents:1},{...batch,partnerId:'agency'}]){
    await invalid(data,JSON.stringify(data))
  }
  const db=s.env.DB
  const {revision,body}=await db.prepare('SELECT revision,body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  const replace=value=>db.prepare('UPDATE rattan_revisions SET body=? WHERE revision=?').bind(value,revision).run()
  for(const [label,alter] of Object.entries({
    'ambiguous batch':b=>b.batches.push({...b.batches[0],mode:'shadow'}),
    'missing partner':b=>b.partners=[],
    'different mode':b=>b.batches[0].mode='test',
    'foreign line':b=>b.lines[0].partnerId='other',
    'duplicate line':b=>b.lines.push(b.lines[0]),
    'missing snapshot':b=>delete b.extra['payout.batches'],
    'duplicate snapshot':b=>b.extra['payout.batches'].push(b.extra['payout.batches'][0]),
    'wrong allocation':b=>b.extra['payout.batches'][0].rows[0].payableCents--,
    'wrong total':b=>b.batches[0].cents++,
    'unsafe amount':b=>b.batches[0].cents=Number.MAX_SAFE_INTEGER+1,
    'foreign currency':b=>b.terms[0].currency='EUR',
    'missing source':b=>b.facts=[],
    'ambiguous source':b=>b.facts.push(b.facts[0]),
    'changed source':b=>b.facts[0].evidence='another',
    'untracked settlement':b=>delete b.extra['payout.receipts'],
    'ambiguous receipt':b=>b.receipts.push(b.receipts[0]),
    'impossible settlement':b=>b.receipts[0].cents=1501,
  })){
    const book=JSON.parse(body)
    alter(book)
    await replace(JSON.stringify(book))
    await invalid(batch,label)
  }
  await replace(body)
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM agent_door_approvals').first('n'),0)
  assert.deepEqual(await usage(s),[])
  assert.equal((await s.tool('workspace.revision')).structuredContent.revision,revision)
})

test('replacing evidence after admission returns no statement, review or usage',async t=>{
  const {s,args}=await close(t)
  await s.adopt(policy('review'))
  await s.env.DB.prepare(`CREATE TRIGGER replace_export AFTER INSERT ON agent_door_usage
    WHEN NEW.agent='recorder' BEGIN
      UPDATE rattan_revisions SET body=json_set(body,'$.batches[0].cutoff','2026-03-02T00:00:00.000Z')
      WHERE revision=(SELECT MAX(revision) FROM rattan_revisions);
    END`).run()
  const reply=await inspect(s,args(batch))
  assert.equal(money(reply).facts.measure,1500)
  assert.equal(code(reply),'revision_conflict')
  assert.equal(reply.structuredContent,undefined)
  assert.equal(review(reply),undefined)
  assert.deepEqual(await usage(s),[])
})

test('fresh exports and replays retain the exact delegation, consent, Pause and Stop boundaries',async t=>{
  const {s,args}=await close(t)
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  const {ops,partner,roster,call}=await computers(s,pairs)
  const request=args(batch)
  await roster()
  for(const token of [partner.token,ops.token]){
    const refused=await s.tool(operation,request,{...token,scope:recorder.scope})
    assert.equal(code(refused),'forbidden')
    assert.equal(money(refused),undefined)
    assert.doesNotMatch(JSON.stringify(refused),/1500 USD cents|billing\/sale/)
  }
  assert.equal(code(await s.tool(operation,request,{...ops.token,
    scope:pairs['rattan.payout.record_receipts'].join(' ')})),'forbidden')
  const exported=await call(operation,request)
  assert.equal(exported.structuredContent.result.cents,1500)
  await roster('member')
  assert.equal(code(await call(operation,request)),'forbidden')
  assert.equal(code(await s.tool(operation,request,{...recorder,scope:''})),403)
  await s.adopt(policy('review'))
  assert.ok(review(await inspect(s,request)))
  await s.adopt(policy('review'),{paused:true})
  assert.equal(code(await inspect(s,request)),'agents_paused')
  await s.adopt(policy('review'),{revoked:{agents:[],consents:['consent']}})
  assert.equal(code(await inspect(s,request)),401)
  await s.adopt(policy('review'))
  await s.roster(null,true)
  for(const input of [request,args(batch)])assert.equal(code(await inspect(s,input)),401)
  assert.deepEqual(await usage(s),[1500])
})

test('retained decisions keep their measure and consume daily capacity across a Worker upgrade',async t=>{
  const {s,shadow,args}=await close(t)
  const baseline=process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_BASE_WORKER
  if(baseline){
    await s.reopen(baseline)
    await s.adopt(policy('approval'))
    const legacy=await hold(s,args(batch))
    await s.reopen()
    assert.equal((await legacy.approve()).code,'approval_evidence_changed')
    assert.deepEqual(await usage(s),[])
    await s.reopen(baseline)
  }
  await s.adopt(policy('review'))
  const original=args(batch)
  const first=await inspect(s,original)
  const prior=money(first).facts.measure
  assert.ok(review(first))
  await shadow()
  await s.reopen()
  const replay=await inspect(s,original)
  assert.deepEqual([review(replay),money(replay).facts.measure],[review(first),prior])
  assert.deepEqual(replay.structuredContent,first.structuredContent)
  assert.deepEqual(await usage(s),[prior])
  const fresh=args(batch)
  await s.adopt(policy('review',{max_per_day:usd(prior+1499)}))
  assert.equal(code(await inspect(s,fresh)),'policy_blocked')
  await s.adopt(policy('review',{max_per_day:usd(prior+1500)}))
  const current=await inspect(s,fresh)
  assert.ok(review(current))
  assert.equal(money(current).facts.measure,1500)
  assert.deepEqual(await usage(s),[prior,1500])
  if(baseline){
    for(const build of [baseline,undefined]){
      await s.reopen(build)
      assert.deepEqual(await usage(s),[prior,1500])
      assert.equal((await s.tool('workspace.revision')).structuredContent.revision,fresh.revision)
      const {reviews}=await (await s.send('/agents/api/reviews',undefined,{cookie:s.cookie})).json()
      assert.deepEqual(reviews.map(r=>r.id).sort(),[review(first),review(current)].sort())
    }
  }
})

test('a book stripped down to an apparently valid zero close is not the retained preparation',async t=>{
  const {s,args,shadow}=await close(t)
  await shadow()
  await s.adopt(policy('approval'))
  const db=s.env.DB
  const {revision,body}=await db.prepare('SELECT revision,body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  for(const [name,alter] of Object.entries({
    'stripped allocation':book=>{
      Object.assign(book.batches[0],{lineIds:[],cents:0})
      book.extra['payout.batches'][0].rows=[]
    },
    'altered cutoff':book=>book.batches[0].cutoff='2026-03-03T00:00:00.000Z',
    'replaced source amount':book=>book.facts.find(f=>f.id==='sale').cents++,
    'different preparer':book=>book.extra['payout.batches'][0].preparedBy='other@example.test',
  })){
    const book=JSON.parse(body)
    alter(book)
    await db.prepare('UPDATE rattan_revisions SET body=? WHERE revision=?').bind(JSON.stringify(book),revision).run()
    const response=await inspect(s,args(batch))
    assert.equal(code(response),'invalid_arguments',name)
    assert.equal(money(response),undefined)
  }
  assert.deepEqual(await usage(s),[])
})

test('the final export read still requires the preparation when only its retained revision changed',async t=>{
  const {s,args,shadow}=await close(t)
  await shadow()
  await s.adopt(policy('review'))
  await s.env.DB.prepare(`CREATE TRIGGER replace_preparation AFTER INSERT ON agent_door_usage
    WHEN NEW.agent='recorder' BEGIN
      UPDATE rattan_revisions SET actor='other@example.test' WHERE operation='payout.prepare';
    END`).run()
  const result=await inspect(s,args(batch))
  assert.equal(money(result).facts.measure,1500)
  assert.equal(code(result),'forbidden')
  assert.equal(result.structuredContent,undefined)
  assert.deepEqual(await usage(s),[])
})

test('approval binds the current fee evidence without disclosing transfer or contact details',async t=>{
  const {s,args,write}=await close(t)
  await write('payout.record_receipts',event('partial',400,{feeCents:25}))
  await s.adopt(policy('approval'))
  const pending=await hold(s,args(batch))
  assert.doesNotMatch(JSON.stringify(pending.approval.summary),/finance\/partial|billing\/sale|@/)
  await s.env.DB.prepare(`UPDATE rattan_revisions SET body=json_set(body,'$.extra."payout.receipts"[0].feeCents',26)
    WHERE revision=(SELECT MAX(revision) FROM rattan_revisions)`).run()
  assert.equal((await pending.approve()).code,'approval_evidence_changed')
  assert.deepEqual(await usage(s),[])
})
