import { savedBook, rewrite, rewriteSql } from './saved.mjs'
import { withheldClasses } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {operation,recorder,code,decision,money,usd,event,policy,close,usage,ownerPage,queueRow,approvalViews} from './payout-policy.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {datedStore,setClock} from './clock.mjs'

test('USD 50 policy sees the same USD 15 close before and after a USD 120 shadow sale',async t=>{
  const {s,shadow,args,record,write}=await close(t)
  await s.adopt(policy('approval'))
  const data=event('complete',1500)
  const before=await record(args(data))
  await shadow()
  const after=await record(args(data))
  for(const reply of [before,after]){
    assert.equal(decision(reply).disposition,'approval')
    assert.equal((await withheldClasses(s,reply)).find(row=>row.class==='money').facts.measure,1500)
  }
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

test('partial evidence cannot split the batch limit and only admitted calls use the elected daily allowance',async t=>{
  const {s,args,record,write}=await close(t)
  const evidence='journal/1'
  const submitted=args(event('submitted',1000,{evidence,status:'submitted'}))
  for(const max of [usd(1499),{amount:5000,currency:'EUR'}]){
    await s.adopt(policy('autonomous',{max}))
    const blocked=await record(submitted)
    assert.equal(code(blocked),'policy_blocked')
    assert.equal((await withheldClasses(s,blocked)).find(row=>row.class==='money').facts.measure,1500)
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
    assert.equal(batch.cents,1500)
    assert.equal(target.name,'Test agency, live payout of USD 15.00')
    const {id:receiptId,status,cents}=call.data
    assert.ok(items[1].startsWith(status==='unknown'?'Outcome not known, no sum given on ':`Paid: USD ${(cents/100).toFixed(2)} on `),items[1])
    assert.ok(items.includes('Record '+receiptId))
    assert.match(items.at(-1),/^Evidence version [0-9a-f]{64}$/)
    assert.equal(approval.classes.find(c=>c.class==='money').facts.measure,1500)
    assert.ok(!JSON.stringify(approval.summary).includes(call.data.evidence))
    const {revision,summary_sha256}=approval
    return {
      label:items.at(-1),
      approve:async()=> (await (await s.send(path+'/approve',{revision,summary_sha256},owner)).json()).approval,
      resume:()=>record(call,pending.requestState),
    }
  }
  const replaced=await hold(args(event('before-replacement',1500)))
  await rewrite(s.env.DB,book=>{book.batches[0].cutoff='2026-03-02T00:00:00.000Z'})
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
  const active={...recorder,consent:'fresh'}
  assert.ok((await s.tool('workspace.revision',{}, {...active,scope:'rattan:workspace:read'})).structuredContent)
  await s.roster(null,true)
  assert.equal(code(await s.tool(operation,winner,active)),401)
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
  const revision=await db.prepare('SELECT MAX(revision) AS revision FROM rattan_revisions').first('revision')
  const body=JSON.stringify(await savedBook(db))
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
      ${await rewriteSql(s.env.DB,book=>{book.batches[0].cutoff='2026-03-02T00:00:00.000Z'})};
    END`).run()
  const call=args(event('payment',1500))
  const result=await record(call)
  assert.equal((await withheldClasses(s,result)).find(row=>row.class==='money').facts.measure,1500)
  assert.equal(code(result),'revision_conflict')
  const row=await s.env.DB.prepare('SELECT revision,body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
  assert.equal(row.revision,call.revision)
  assert.equal(JSON.parse(row.body).batches[0].cutoff,'2026-03-02T00:00:00.000Z')
  assert.deepEqual(JSON.parse(row.body).receipts,[])
  assert.deepEqual(await usage(s),[])
})

async function evidence(s) {
  const tables=['agent_door_approvals','agent_door_reviews','agent_door_usage','agent_door_audit',
    'agent_door_calls','agent_door_events','rattan_revisions']
  const db=s.env.DB
  const rows=await db.batch(tables.map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid')))
  return JSON.stringify(rows.map(r=>r.results))
}

test('receipt review and pending approval show the batch separately from each event across a display rollback',async t=>{
  const {s,args,record}=await close(t)
  const previous=process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_DISPLAY_BASE_WORKER
  if(previous)await s.reopen(previous)
  await s.adopt(policy('review'))
  const first=await record(args(event('partial',400)))
  const review=first._meta['com.runeditrun/review'].id
  await s.adopt(policy('approval'))
  const call=args(event('rest',1100))
  const held=await record(call)
  const id=held._meta['com.runeditrun/approval'].id
  const path='/agents/api/approvals/'+id
  const owner={cookie:s.cookie}
  const read=async()=> (await (await s.send(path,undefined,owner)).json()).approval
  const approval=await read()
  assert.equal(approval.state,'pending')
  assert.equal(approval.classes.find(c=>c.class==='money').facts.measure,1500)
  assert.equal(approval.summary.amount,undefined)
  const saved=await evidence(s)
  const oldPages=async()=>{
    assert.match(queueRow(await ownerPage(s),'review',review),/Moving money: 1,500 USD/)
    assert.match(await ownerPage(s,'/agents/approvals/'+id),/1,500 USD/)
    assert.ok(await evidence(s)===saved)
  }
  if(previous)await oldPages()
  for(const build of previous?[undefined,previous,undefined]:[undefined]){
    await s.reopen(build)
    if(build){
      await oldPages()
      continue
    }
    const row=queueRow(await ownerPage(s),'review',review)
    assert.match(row,/Paid: USD 4\.00 on /)
    assert.match(row,/Before this, nothing is recorded as paid on it/)
    const views=await approvalViews(s,approval)
    for(const html of views){
      assert.match(html,/Paid: USD 11\.00 on /)
      assert.match(html,/Before this, USD 4\.00 is recorded as paid on it/)
    }
    for(const html of [row,...views]){
      assert.match(html.split('<button')[0],/Financial actions: Policy amount USD 15\.00 \(1,500 minor units\), a known counterparty/)
      assert.match(html,/Test agency, live payout of USD 15\.00/)
      assert.match(html,/Sale sale from buyer, USD 30\.00, Feb 3, 2026: USD 15\.00/)
      assert.ok(html.includes(approval.summary.items[0]))
      assert.doesNotMatch(html,/1,500 USD|Amount:|Payee:|finance\/|unit unknown/)
    }
    assert.deepEqual(await read(),approval)
    assert.deepEqual(await usage(s),[1500])
    assert.ok(await evidence(s)===saved)
  }
  const {revision,summary_sha256}=approval
  const approved=await s.send(path+'/approve',{revision,summary_sha256},owner)
  assert.equal((await approved.json()).approval.state,'executed')
  const result=await record(call,held.requestState)
  assert.equal(result.structuredContent.result.settledCents,1500)
  assert.deepEqual((await record(call,held.requestState)).structuredContent,result.structuredContent)
  assert.deepEqual(await usage(s),[1500,1500])
  if(process.env.RATTAN_BUILT_WORKER==='1')assert.equal(s.outboundRequests,0)
})

test('A payment record approved twice, or 29 days after it was asked, is recorded once',async t=>{
  setClock(t,'2031-03-03T09:00:00Z')
  const {s,args,record,write}=await close(t,datedStore)
  const waiting=policy('approval')
  waiting.rules.at(-1).wait='P30D'
  await s.adopt(waiting)
  await s.env.DB.prepare('UPDATE oa_sessions SET expires_at=?').bind(Number.MAX_SAFE_INTEGER).run()
  const call=args(event('paid',1500))
  const held=await record(call)
  assert.equal(held.resultType,'input_required')
  const owner={cookie:s.cookie},path='/agents/api/approvals/'+held._meta['com.runeditrun/approval'].id
  const {approval}=await (await s.send(path,undefined,owner)).json()
  const yes=async()=>{
    const {approval:answered,code}=await (await s.send(path+'/approve',{revision:approval.revision,summary_sha256:approval.summary_sha256},owner)).json()
    return answered?.state??code
  }
  setClock(t,'2031-04-01T09:00:00Z')
  // The company renews its signed policy; the bearer that asked ended weeks ago.
  await s.adopt(waiting,{revision:2,seq:2})
  // One yes runs it. Another at that moment sees it running or done, or is refused because the request moved on.
  const together=await Promise.all([yes(),yes(),yes(),yes()])
  assert.ok(together.includes('executed'),together.join(' '))
  assert.deepEqual(together.filter(state=>!['executed','executing','approval_conflict'].includes(state)),[])
  assert.equal(await yes(),'executed')
  const first=await record(call)
  assert.equal(first.structuredContent.result.settledCents,1500)
  assert.deepEqual((await record(call)).structuredContent,first.structuredContent)
  assert.deepEqual(await usage(s),[1500])
  await s.adopt(autonomousPolicy())
  const {receipts}=await write('report.run',{mode:'live'})
  assert.deepEqual(receipts.map(row=>row.id),['paid'])
})
