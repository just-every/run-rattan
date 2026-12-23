import { savedBook, rewrite, rewriteSql } from './saved.mjs'
import { withheldClasses, withdrawnApproval } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computers} from './computer.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {recorder,code,decision,money,usd,event,policy,close,reservations,ownerPage,queueRow,approvalViews} from './payout-policy.mjs'

const operation='payout.export'
const review=r=>r._meta?.['com.runeditrun/review']?.id
const inspector={...recorder,scope:'rattan:payout:inspect',consent:'inspection-consent'}
const inspect=(s,call,state)=>s.tool(operation,call,inspector,undefined,state)
const batch={id:'close'}
const sensitive=[{class:'sensitive',facts:{measure:1,kind:'payout statement'}}]
const classes=r=>decision(r)?.classes.map(({class:risk,facts})=>({class:risk,facts}))
const owner=s=>({cookie:s.cookie})
const reviews=async s=>(await (await s.send('/agents/api/reviews',undefined,owner(s))).json()).reviews

function inspectionPolicy(action,limits={}) {
  const document=autonomousPolicy()
  const agent=recorder.act.sub
  document.reviewers=['role:owner']
  document.rules.push({id:'no-pay',class:'money',agent,do:'blocked'},
    {id:'no-send',class:'external',agent,do:'blocked'},
    {id:'inspect',class:'sensitive',agent,seed:'rattan',do:action,...limits,
      ...(action==='approval'?{approver:['role:owner'],wait:'PT1H'}:{})})
  return document
}

function checkSummary(summary,{id,mode,cents}) {
  const {target,items,amount,payee,recipients}=summary
  assert.deepEqual(target,{id,name:`Test agency, ${mode} payout of USD ${(cents/100).toFixed(2)}`})
  assert.deepEqual(amount,{value:cents/100,currency:'USD'})
  assert.ok(items[0].trim())
  assert.match(items.at(-1),/^Evidence version [0-9a-f]{64}$/)
  assert.equal(payee,undefined)
  assert.equal(recipients,undefined)
  // The owner reads whose statement it is, and no customer, contact or evidence reference.
  assert.doesNotMatch(JSON.stringify({...summary,target:{id}}),/billing|finance\/|archive\/|@|buyer|agency|comparison/)
}

async function hold(s,call,who=inspector) {
  const pending=await s.tool(operation,call,who)
  assert.equal(pending.resultType,'input_required')
  assert.equal(pending.structuredContent,undefined)
  const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
  const read=async()=> (await (await s.send(path,undefined,owner(s))).json()).approval
  const approval=await read()
  const {revision,summary_sha256}=approval
  const decide=action=>s.send(path+'/'+action,{revision,summary_sha256},owner(s))
  return {
    approval,read,decide,
    approve:async()=> (await (await decide('approve')).json()).approval,
    resume:()=>s.tool(operation,call,who,undefined,pending.requestState),
  }
}

test('export approval follows one preparation across a shadow sale, a stale hold and restart',async t=>{
  const {s,shadow,args,batch:prepared}=await close(t)
  const previous=process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_DISPLAY_BASE_WORKER
  if(previous)await s.reopen(previous)
  await s.adopt(inspectionPolicy('approval'))
  const before=await hold(s,args(batch))
  await shadow()
  const after=await hold(s,args(batch))
  if(previous){
    for(const html of await approvalViews(s,after.approval))assert.match(html,/Amount \$15\.00/)
    await s.reopen()
    assert.deepEqual(await after.read(),after.approval)
  }
  for(const {approval} of [before,after]){
    assert.equal(approval.tool,'rattan.payout.export')
    assert.deepEqual(approval.classes,sensitive)
    checkSummary(approval.summary,prepared)
    for(const html of await approvalViews(s,approval)){
      assert.match(html.split('<button')[0],/Amount: USD 15\.00<\/p>/)
      assert.ok(html.includes(approval.summary.items[0]))
      assert.ok(html.includes(approval.summary.target.name))
      assert.doesNotMatch(html.replaceAll(approval.summary.target.name,''),/1,500 USD|Moving money|Financial actions|Sending outside|billing\/sale|agency|unit unknown/i)
    }
  }
  assert.deepEqual(before.approval.summary,after.approval.summary)
  // The shadow sale changes nothing in this statement, so the request made before it still stands.
  assert.equal((await before.approve()).state,'executed')
  assert.equal((await before.resume()).structuredContent.result.cents,prepared.cents)
  // Replace both the preparation and its later copy. Both are consistent,
  // but the evidence approved at this same revision and amount has changed.
  const original=await s.env.DB.prepare("SELECT revision FROM rattan_revisions WHERE operation='payout.prepare'").first('revision')
  await rewrite(s.env.DB,book=>{book.batches[0].cutoff='2026-03-02T00:00:00.000Z'},original)
  assert.equal((await after.approve()).code,'approval_evidence_changed')
  const request=args(batch)
  const fresh=await hold(s,request)
  assert.notEqual(after.approval.summary.items.at(-1),fresh.approval.summary.items.at(-1))
  assert.deepEqual(await reservations(s),[sensitive])
  await s.reopen()
  assert.equal((await fresh.approve()).state,'executed')
  const result=await fresh.resume()
  const statement=result.structuredContent.result
  assert.equal(statement.cutoff,'2026-03-02T00:00:00.000Z')
  assert.equal(result.structuredContent.revision,request.revision)
  assert.equal((await s.tool('workspace.revision')).structuredContent.revision,request.revision)
  assert.deepEqual([statement.status,statement.settledCents,statement.receipts],['prepared',0,[]])
  assert.deepEqual((await fresh.resume()).structuredContent,result.structuredContent)
  assert.deepEqual(await reservations(s),[sensitive,sensitive])
  const {results}=await s.env.DB.prepare(`SELECT event FROM agent_door_events
    WHERE json_extract(event,'$.decision_id')=? ORDER BY sequence`).bind(fresh.approval.decision_id).all()
  const events=results.map(r=>JSON.parse(r.event))
  assert.deepEqual(events.map(e=>e.type),['approval.pending','approval.decided'])
  assert.deepEqual(events.map(e=>e.classes),[sensitive,sensitive])
  assert.doesNotMatch(JSON.stringify(events),/billing\/sale|agency|buyer|USD 15\.00|payout of/)
  if(process.env.RATTAN_BUILT_WORKER==='1')assert.equal(s.outboundRequests,0)
})

test('only the separate company grant exposes inspection and it cannot prepare, deliver or record payment',async t=>{
  const {s,args,record}=await close(t)
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  assert.deepEqual(pairs['rattan.payout.export'],[inspector.scope,'rattan:company:payout.export'])
  const list=async who=>(await s.call('tools/list',{},who)).tools
  const tools=await list(inspector)
  assert.deepEqual(tools.map(tool=>tool.name),['rattan.payout.export'])
  const [tool]=tools
  assert.equal(tool._meta['com.runeditrun/scope'],inspector.scope)
  assert.deepEqual(tool._meta['com.runeditrun/classes'],['sensitive'])
  assert.equal(tool.annotations.openWorldHint,false)
  assert.ok(tool.inputSchema.required.includes('idempotency_key'))
  assert.ok(tool.description.trim())
  assert.deepEqual((await list(recorder)).map(t=>t.name),['rattan.payout.prepare','rattan.payout.record_receipts'])
  const guide=await (await s.request(new Request('https://rattan.test/docs/agents',{headers:owner(s)}))).text()
  const section=guide.match(/<h3>rattan\.payout\.export<\/h3>[\s\S]*?<\/section>/)?.[0]
  assert.match(section,/rattan:payout:inspect/)
  assert.ok(section.includes(tool.description))
  assert.ok(section.includes(tool._meta['com.runeditrun/classes'][0]))
  assert.doesNotMatch(section,/rattan:payout:manage|external|money/)
  const call=args(batch)
  for(const scope of [recorder.scope,recorder.scope+' rattan:company:payout.export','rattan:company:payout.export']){
    assert.equal(code(await s.tool(operation,call,{...recorder,scope})),403)
  }
  const payment=args(event('paid',1500))
  const prepare=args({...batch,partnerId:'agency',mode:'live',cutoff:'2026-03-01'})
  for(const [name,input] of [['payout.prepare',prepare],['payout.record_receipts',payment],['handoff.assign',args({caseId:'delivery'})]]){
    assert.equal(code(await s.tool(name,input,inspector)),403)
  }
  await s.adopt(inspectionPolicy('autonomous'))
  assert.equal(code(await record(payment)),'policy_blocked')
  assert.equal(code(await s.tool('payout.prepare',prepare,recorder)),'policy_blocked')
  const external=await s.tool('handoff.assign',args({caseId:'delivery'}),{...recorder,scope:'rattan:handoff:manage'})
  assert.equal(code(external),'policy_blocked')
  assert.equal(decision(external).classes.find(c=>c.class==='external').do,'blocked')
  assert.deepEqual(await reservations(s),[])
  // The private operation needs only a sensitive answer, with no default rule.
  const document=autonomousPolicy()
  document.rules=[{id:'only-money',class:'money',do:'autonomous'}]
  await s.adopt(document)
  assert.deepEqual(await list(inspector),[])
  assert.equal(code(await inspect(s,call)),'policy_unset')
  document.rules=[{id:'private',class:'sensitive',do:'autonomous'}]
  await s.adopt(document)
  assert.deepEqual(await list(recorder),[])
  assert.deepEqual((await list(inspector)).map(t=>t.name),[tool.name])
  assert.equal((await inspect(s,call)).structuredContent.result.status,'prepared')
  assert.deepEqual(await reservations(s),[sensitive])
})

test('sensitive policy controls one statement even with other partners and money and sending blocked',async t=>{
  const {s,args,shadow,write}=await close(t)
  await shadow()
  await write('partner.set_membership',{id:'other',name:'Unrelated',termsId:'terms',
    acceptedAt:'2026-02-01T00:00:00Z',contacts:[{email:'other@example.test',role:'finance'}],evidence:'other/terms'})
  const call=args(batch)
  await s.adopt(inspectionPolicy('blocked'))
  const blocked=await inspect(s,call)
  assert.equal(code(blocked),'policy_blocked')
  assert.deepEqual(await withheldClasses(s,blocked),sensitive)
  assert.equal(blocked.structuredContent,undefined)
  assert.doesNotMatch(JSON.stringify(blocked),/USD 15\.00|payout of|billing\/sale|@|agency|buyer/)
  assert.deepEqual(await reservations(s),[])
  assert.deepEqual(await reviews(s),[])
  await s.adopt(inspectionPolicy('review'))
  const state=()=>s.env.DB.prepare(`SELECT revision,body,(SELECT COUNT(*) FROM agent_door_events) events
    FROM rattan_revisions ORDER BY revision DESC LIMIT 1`).first()
  const snapshot=await state()
  const attempts=await Promise.all([inspect(s,call),inspect(s,call)])
  const first=attempts.find(r=>r.structuredContent)
  assert.ok(first&&review(first))
  for(const result of attempts){
    if(result.structuredContent)assert.equal(review(result),review(first))
    else assert.equal(code(result),'call_in_progress')
  }
  assert.deepEqual(classes(first),sensitive)
  assert.equal(decision(first).disposition,'review')
  assert.equal(first.structuredContent.revision,call.revision)
  const statement=first.structuredContent.result
  assert.deepEqual([statement.id,statement.partnerId,statement.mode,statement.cents,statement.status,
    statement.outstandingCents,statement.settledCents,statement.receipts],['close','agency','live',1500,'prepared',1500,0,[]])
  assert.doesNotMatch(JSON.stringify(statement),/comparison|12000|Unrelated|other@/)
  assert.equal(code(await inspect(s,{...call,data:{id:'other'}})),'idempotency_conflict')
  await s.reopen()
  const replay=await inspect(s,call)
  assert.equal(review(replay),review(first))
  assert.deepEqual(replay.structuredContent,first.structuredContent)
  const [entry,...others]=await reviews(s)
  assert.deepEqual(others,[])
  assert.equal(entry.id,review(first))
  assert.deepEqual(entry.classes,sensitive)
  checkSummary(entry.summary,statement)
  const row=queueRow(await ownerPage(s),'review',entry.id)
  assert.match(row,/Amount: USD 15\.00<\/p>/)
  assert.ok(row.includes(entry.summary.target.name))
  assert.ok(row.includes(entry.summary.items[0]))
  assert.doesNotMatch(row.replaceAll(entry.summary.target.name,''),/Moving money|Financial actions|Sending outside|1,500 USD|billing|@|agency|unit unknown/)
  const marked=await s.send('/agents/api/reviews/'+entry.id+'/reviewed',{},owner(s))
  assert.equal((await marked.json()).review.state,'reviewed')
  const ids=new Set([entry.id])
  for(let i=0;i<2;i++){
    const next=await inspect(s,args(batch))
    assert.deepEqual(classes(next),sensitive)
    assert.ok(review(next))
    ids.add(review(next))
    assert.deepEqual([next.structuredContent.result.status,next.structuredContent.result.receipts,
      next.structuredContent.result.settledCents],['prepared',[],0])
  }
  assert.equal(ids.size,3)
  assert.deepEqual(await reservations(s),[sensitive,sensitive,sensitive])
  assert.deepEqual(await state(),snapshot)
  assert.deepEqual((await write('workspace.read',{})).batches,['close'])
  assert.deepEqual((await write('report.run',{mode:'live'})).receipts,[])
  if(process.env.RATTAN_BUILT_WORKER==='1')assert.equal(s.outboundRequests,0)
  await s.adopt(inspectionPolicy('blocked'))
  assert.equal(code(await inspect(s,call)),'policy_blocked')
})

test('sensitive limits count distinct inspections and a replay never adds a reservation',async t=>{
  const {s,args}=await close(t)
  const document=inspectionPolicy('autonomous',{max:1,max_per_day:3})
  document.rules.push({id:'limit',agent:recorder.act.sub,class:'sensitive',do:'blocked'})
  await s.adopt(document)
  const call=args(batch)
  const first=await inspect(s,call)
  assert.deepEqual(first.structuredContent.result.receipts,[])
  assert.deepEqual((await inspect(s,call)).structuredContent,first.structuredContent)
  for(let i=0;i<2;i++)assert.equal((await inspect(s,args(batch))).structuredContent.result.settledCents,0)
  assert.equal(code(await inspect(s,args(batch))),'policy_blocked')
  assert.deepEqual(await reservations(s),[sensitive,sensitive,sensitive])
})

test('only recording verified events uses the full batch money limit, even after partial settlement',async t=>{
  const {s,args,write,record,shadow}=await close(t)
  await shadow()
  const recording=policy('autonomous',{max:usd(1500),max_per_day:usd(4500)})
  await s.adopt(recording)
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
  await s.adopt(inspectionPolicy('review'))
  const next=await inspect(s,args(batch))
  const statement=next.structuredContent.result
  assert.deepEqual(classes(next),sensitive)
  checkSummary((await reviews(s)).find(r=>r.id===review(next)).summary,prepared)
  assert.deepEqual(statement.receipts,partial.structuredContent.result.receipts)
  assert.deepEqual(statement.pendingTransfer,partial.structuredContent.result.pendingTransfer)
  assert.deepEqual([statement.settledCents,statement.netSettledCents,statement.outstandingCents,
    statement.pendingTransfer.cents,statement.availableToSubmitCents],[400,375,1100,1100,0])
  await s.adopt(recording)
  const rest=args(event('remainder',1100,{evidence,feeCents:0}))
  const settled=await record(rest)
  // A completed receipt is collected at the spent daily limit, and reserves nothing.
  const spent=await reservations(s)
  assert.deepEqual((await record(rest)).structuredContent,settled.structuredContent)
  assert.deepEqual(await reservations(s),spent)
  const last=await inspect(s,args(batch))
  assert.deepEqual(classes(last),sensitive)
  assert.equal(last.structuredContent.result.outstandingCents,0)
  const live=await write('report.run',{mode:'live'})
  assert.deepEqual(live.receipts.map(r=>r.id),['sent','partial','remainder'])
  assert.equal(live.balances.settledCents,1500)
  assert.equal((await write('report.run',{mode:'shadow'})).balances.settledCents,0)
  const receipt=[{class:'sensitive',facts:{measure:1,kind:'partner records'}},
    {class:'money',facts:{measure:1500,currency:'USD',counterparty:'known'}}]
  assert.deepEqual(await reservations(s),[sensitive,receipt,receipt,sensitive,receipt,sensitive])
})

test('mode and holds stay on their own statement even when nothing can be submitted',async t=>{
  const {s,args,write,shadow}=await close(t)
  await shadow()
  await write('claim.resolve',{saleId:'comparison'})
  await write('commission.reconcile',{})
  const prepare=(id,mode)=>write('payout.prepare',{id,mode,partnerId:'agency',cutoff:'2026-03-01'})
  await prepare('archive','shadow')
  await prepare('empty','test')
  await write('source.reconcile',{facts:[{id:'fraction',kind:'sale',saleId:'fraction',mode:'test',
    customer:'buyer',offering:'Annual',cents:2470,occurredAt:'2026-02-04T00:00:00Z',evidence:'billing/test'}]})
  await write('claim.resolve',{saleId:'fraction'})
  await write('commission.reconcile',{})
  await prepare('fractional','test')
  await write('source.reconcile',{facts:[{id:'refund',kind:'refund',saleId:'sale',mode:'live',
    customer:'buyer',offering:'Annual',cents:500,occurredAt:'2026-02-06T00:00:00Z',evidence:'billing/refund'}]})
  await s.adopt(inspectionPolicy('review'))
  for(const [id,mode,cents] of [['archive','shadow',6000],['empty','test',0],['fractional','test',1235],['close','live',1500]]){
    const result=await inspect(s,args({id}))
    assert.deepEqual(classes(result),sensitive)
    checkSummary((await reviews(s)).find(r=>r.id===review(result)).summary,{id,mode,cents})
    const row=queueRow(await ownerPage(s),'review',review(result))
    assert.ok(row.includes('Amount: USD '+(cents/100).toFixed(2)+'</p>'))
    assert.doesNotMatch(row,/Financial actions|Sending outside|unit unknown/)
    const statement=result.structuredContent.result
    assert.deepEqual([statement.id,statement.mode,statement.cents,statement.availableToSubmitCents],
      [id,mode,cents,0])
    if(mode==='live')assert.equal(statement.stale,true)
  }
})

test('invalid selectors, ambiguous preparation and inconsistent history cannot be approved or counted',async t=>{
  const {s,args,write}=await close(t)
  await write('payout.record_receipts',event('partial',400))
  await s.adopt(inspectionPolicy('approval'))
  const invalid=async(data,label)=>{
    const r=await inspect(s,args(data))
    assert.equal(code(r),'invalid_arguments',label)
    assert.equal(classes(r),undefined,label)
    assert.doesNotMatch(JSON.stringify(r),/private-sibling|billing\/sale|finance\/partial/,label)
    assert.equal(r.structuredContent,undefined,label)
    assert.equal(r._meta['com.runeditrun/approval'],undefined,label)
  }
  for(const data of [{},{batchId:'close'},{id:' '},{id:123},{id:'missing'},{id:'partial'},
    {...batch,batchId:'close'},{...batch,mode:'live'},{...batch,cents:1},{...batch,partnerId:'agency'}]){
    await invalid(data,JSON.stringify(data))
  }
  const db=s.env.DB
  const revision=await db.prepare('SELECT MAX(revision) AS revision FROM rattan_revisions').first('revision')
  const body=JSON.stringify(await savedBook(db))
  const replace=value=>db.prepare('UPDATE rattan_revisions SET body=? WHERE revision=?').bind(value,revision).run()
  for(const [label,alter] of Object.entries({
    'ambiguous batch':b=>b.batches.push({...b.batches[0],mode:'shadow'}),
    'missing sibling history':b=>b.batches.push({...b.batches[0],id:'private-sibling'}),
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
  assert.deepEqual(await reservations(s),[])
  assert.equal((await s.tool('workspace.revision')).structuredContent.revision,revision)
})

test('replacing evidence after admission returns no statement, review or usage',async t=>{
  const {s,args}=await close(t)
  await s.adopt(inspectionPolicy('review'))
  await s.env.DB.prepare(`CREATE TRIGGER replace_export AFTER INSERT ON agent_door_usage
    WHEN NEW.agent='recorder' BEGIN
      ${await rewriteSql(s.env.DB,book=>{book.batches[0].cutoff='2026-03-02T00:00:00.000Z'})};
    END`).run()
  const reply=await inspect(s,args(batch))
  assert.deepEqual(await withheldClasses(s,reply),sensitive)
  assert.equal(code(reply),'revision_conflict')
  assert.equal(reply.structuredContent,undefined)
  assert.equal(review(reply),undefined)
  assert.deepEqual(await reservations(s),[])
})

test('fresh exports and replays retain the exact delegation, consent, Pause and Stop boundaries',async t=>{
  const {s,args}=await close(t)
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  const {ops,partner,roster,call}=await computers(s,pairs)
  const request=args(batch)
  await roster()
  for(const token of [partner.token,ops.token]){
    const refused=await s.tool(operation,request,{...token,scope:inspector.scope})
    assert.equal(code(refused),'forbidden')
    assert.equal(classes(refused),undefined)
    assert.doesNotMatch(JSON.stringify(refused),/USD 15\.00|payout of|billing\/sale/)
  }
  const [manage,other]=pairs['rattan.payout.record_receipts']
  assert.equal(code(await s.tool(operation,request,{...ops.token,scope:manage+' '+other})),403)
  assert.equal(code(await s.tool(operation,request,{...ops.token,scope:inspector.scope+' '+other})),'forbidden')
  const exported=await call(operation,request)
  assert.equal(exported.structuredContent.result.cents,1500)
  await roster('member')
  assert.equal(code(await call(operation,request)),'forbidden')
  assert.equal(code(await s.tool(operation,request,{...recorder,scope:''})),403)
  await s.adopt(inspectionPolicy('review'))
  assert.ok(review(await inspect(s,request)))
  await s.adopt(inspectionPolicy('review'),{paused:true})
  assert.equal(code(await inspect(s,request)),'agents_paused')
  await s.adopt(inspectionPolicy('review'),{revoked:{agents:[],consents:[inspector.consent]}})
  for(const input of [request,args(batch)])assert.equal(code(await inspect(s,input)),401)
  await s.adopt(inspectionPolicy('approval'),{revoked:{agents:[],consents:[inspector.consent]}})
  const held=await hold(s,args(batch),{...inspector,consent:'fresh'})
  await s.roster(null,true)
  await s.reopen()
  assert.equal((await held.decide('approve')).status,403)
  assert.equal(code(await held.resume()),401)
  for(const input of [request,args(batch)])assert.equal(code(await inspect(s,input)),401)
  assert.deepEqual(await reservations(s),[sensitive])
})

const baseline=process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_BASE_WORKER

test('neither a money veto nor a sending veto turns a dormant management grant into inspection',async t=>{
  const {s,args}=await close(t)
  for(const risk of ['money','external']){
    if(baseline)await s.reopen(baseline)
    const document=autonomousPolicy()
    document.rules.push({id:'restrict',class:risk,do:'blocked'})
    await s.adopt(document)
    const rpc=await s.authorize(recorder)
    const call=args(batch)
    const prior=()=>rpc('tools/call',{name:'rattan.payout.export',arguments:call})
    if(baseline){
      const refused=await prior()
      assert.equal(code(refused),'policy_blocked')
      assert.equal(decision(refused).classes.find(c=>c.class===risk).do,'blocked')
      await s.reopen()
    }
    // Same bearer, policy, store and request. Only a separate grant admits it.
    assert.equal(code(await prior()),403)
    assert.equal(code(await s.tool(operation,call,recorder)),403)
    const fresh=await inspect(s,call)
    assert.deepEqual(classes(fresh),sensitive)
    assert.equal(fresh.structuredContent.result.settledCents,0)
  }
  assert.deepEqual(await reservations(s),[sensitive,sensitive])
})

test('pending evidence stays with the original decision and an owner refusal survives restart',async t=>{
  const {s,args}=await close(t)
  if(baseline){
    await s.reopen(baseline)
    await s.adopt(policy('approval'))
    const legacy=await hold(s,args(batch),recorder)
    // Even if the issuer supplied both scopes during a rollback, the old
    // approval covered different classes and a different display summary.
    const both=await hold(s,args(batch),{...recorder,scope:recorder.scope+' '+inspector.scope})
    assert.match(await ownerPage(s,'/agents/approvals/'+legacy.approval.id),/1,500 USD/)
    await s.reopen()
    for(const html of await approvalViews(s,legacy.approval)){
      assert.match(html.split('<button')[0],/Financial actions: Policy amount USD 15\.00 \(1,500 minor units\)/)
      assert.ok(html.includes(legacy.approval.summary.target.name))
      assert.ok(html.includes(legacy.approval.summary.items[0]))
      assert.doesNotMatch(html,/1,500 USD|Amount:|unit unknown/)
    }
    assert.deepEqual(await legacy.read(),legacy.approval)
    assert.deepEqual(await both.read(),both.approval)
    assert.equal((await legacy.approve()).code,'insufficient_scope')
    assert.equal((await both.approve()).code,'approval_evidence_changed')
    assert.equal((await both.resume()).structuredContent,undefined)
    assert.deepEqual((await legacy.read()).summary,legacy.approval.summary)
    assert.deepEqual(await reservations(s),[])
  }
  await s.adopt(inspectionPolicy('approval'))
  const refused=await hold(s,args(batch))
  assert.equal((await (await refused.decide('reject')).json()).approval.state,'rejected')
  await s.reopen()
  assert.equal(code(await refused.resume()),'approval_rejected')
  const withdrawn=await hold(s,args(batch))
  await s.adopt(inspectionPolicy('approval'),{revoked:{agents:[],consents:[inspector.consent]}})
  await withdrawnApproval(await withdrawn.decide('approve'))
  assert.equal(code(await withdrawn.resume()),401)
  assert.deepEqual(await reservations(s),[])
})

test('retained reviews and daily usage survive upgrade, rollback and new inspections',async t=>{
  const {s,shadow,args,record}=await close(t)
  const prior=[]
  let priorReviews=[]
  if(baseline){
    await s.reopen(baseline)
    await s.adopt(policy('review',{max:usd(1500),max_per_day:usd(3000)}))
    const original=args(batch)
    const first=await s.tool(operation,original,recorder)
    const second=await s.tool(operation,args(batch),recorder)
    for(const result of [first,second]){
      assert.ok(review(result))
      assert.equal(result.structuredContent.result.settledCents,0)
      assert.deepEqual(money(result).facts,{measure:1500,currency:'USD',counterparty:'known'})
      assert.deepEqual(decision(result).classes.find(c=>c.class==='external').facts,{measure:1,counterparty:'public'})
      prior.push(classes(result))
    }
    assert.equal(code(await s.tool(operation,args(batch),recorder)),'policy_blocked')
    priorReviews=await reviews(s)
    assert.equal(priorReviews.length,2)
    const before=queueRow(await ownerPage(s),'review',review(first))
    assert.match(before,/Moving money: 1,500 USD/)
    await shadow()
    await s.reopen()
    assert.deepEqual(await reviews(s),priorReviews)
    const after=queueRow(await ownerPage(s),'review',review(first))
    assert.match(after,/Financial actions: Policy amount USD 15\.00 \(1,500 minor units\)/)
    assert.match(after,/Sending outside the company: 1 recipient/)
    assert.doesNotMatch(after,/1,500 USD|Amount:|unit unknown/)
    assert.equal(code(await s.tool(operation,original,recorder)),403)
    // A new grant cannot bypass the old decision's money limit on replay.
    assert.equal(code(await inspect(s,original)),'policy_blocked')
    await s.adopt(policy('review'))
    const replay=await inspect(s,original)
    assert.equal(review(replay),review(first))
    assert.deepEqual(decision(replay).classes,decision(first).classes)
    assert.deepEqual(replay.structuredContent,first.structuredContent)
    assert.equal(code(await inspect(s,{...original,data:{id:'other'}})),'idempotency_conflict')
    await s.adopt(inspectionPolicy('review'))
    assert.equal(code(await inspect(s,original)),'policy_blocked')
  }
  assert.deepEqual(await reservations(s),prior)
  await s.adopt(inspectionPolicy('review'))
  const fresh=args(batch)
  const current=await inspect(s,fresh)
  assert.ok(review(current))
  assert.deepEqual(classes(current),sensitive)
  const history=[...prior,sensitive]
  const retained=await reviews(s)
  assert.equal(retained.length,priorReviews.length+1)
  for(const entry of priorReviews)assert.deepEqual(retained.find(r=>r.id===entry.id),entry)
  for(const build of baseline?[baseline,undefined]:[undefined]){
    await s.reopen(build)
    assert.deepEqual(await reservations(s),history)
    assert.deepEqual(await reviews(s),retained)
    assert.equal((await s.tool('workspace.revision')).structuredContent.revision,fresh.revision)
  }
  const replay=await inspect(s,fresh)
  assert.deepEqual(replay.structuredContent,current.structuredContent)
  assert.equal(review(replay),review(current))
  const recorded=prior.length*1500
  const call=args(event('partial',400))
  for(const limits of [{max:usd(1499)},{max_per_day:usd(recorded+1499)},{max:{amount:1500,currency:'EUR'}}]){
    await s.adopt(policy('autonomous',limits))
    const blocked=await record(call)
    assert.equal(code(blocked),'policy_blocked')
    assert.deepEqual((await withheldClasses(s,blocked)).find(row=>row.class==='money').facts,{measure:1500,currency:'USD',counterparty:'known'})
    assert.deepEqual(await reservations(s),history)
  }
  await s.adopt(policy('review',{max_per_day:usd(recorded+1500)}))
  const partial=await record(call)
  assert.ok(review(partial))
  assert.equal(partial.structuredContent.result.settledCents,400)
  assert.equal(money(partial).facts.measure,1500)
  assert.deepEqual(await reservations(s),[...history,classes(partial)])
  const audit=await (await s.send('/agents/api/audit?agent=recorder',undefined,owner(s))).json()
  assert.equal(audit.differs_from_policy,0)
  assert.ok(audit.rows.some(r=>r.replay_of===decision(current).id&&r.outcome==='replayed'))
})

test('a book stripped down to an apparently valid zero close is not the retained preparation',async t=>{
  const {s,args,shadow}=await close(t)
  await shadow()
  await s.adopt(inspectionPolicy('approval'))
  const db=s.env.DB
  const revision=await db.prepare('SELECT MAX(revision) AS revision FROM rattan_revisions').first('revision')
  const body=JSON.stringify(await savedBook(db))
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
    assert.equal(classes(response),undefined)
  }
  assert.deepEqual(await reservations(s),[])
})

test('the final export read still requires the preparation when only its retained revision changed',async t=>{
  const {s,args,shadow}=await close(t)
  await shadow()
  await s.adopt(inspectionPolicy('review'))
  await s.env.DB.prepare(`CREATE TRIGGER replace_preparation AFTER INSERT ON agent_door_usage
    WHEN NEW.agent='recorder' BEGIN
      UPDATE rattan_revisions SET actor='other@example.test' WHERE operation='payout.prepare';
    END`).run()
  const result=await inspect(s,args(batch))
  assert.deepEqual(await withheldClasses(s,result),sensitive)
  assert.equal(code(result),'forbidden')
  assert.equal(result.structuredContent,undefined)
  assert.deepEqual(await reservations(s),[])
})

test('approval binds the current fee evidence without disclosing transfer or contact details',async t=>{
  const {s,args,write}=await close(t)
  await write('payout.record_receipts',event('partial',400,{feeCents:25}))
  await s.adopt(inspectionPolicy('approval'))
  const pending=await hold(s,args(batch))
  assert.doesNotMatch(JSON.stringify(pending.approval.summary),/finance\/partial|billing\/sale|@/)
  await rewrite(s.env.DB,book=>{book.extra['payout.receipts'][0].feeCents=26})
  assert.equal((await pending.approve()).code,'approval_evidence_changed')
  assert.deepEqual(await reservations(s),[])
})
