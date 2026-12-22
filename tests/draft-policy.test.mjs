import { withheldClasses, independentWithdrawals, withdrawal } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {autonomousPolicy} from './agent-signing.mjs'
import {computers} from './computer.mjs'
import {origin} from './close.mjs'
import {close,code,decision,event} from './payout-policy.mjs'

const built=process.env.RATTAN_BUILT_WORKER==='1'
const baseline=built&&process.env.RATTAN_BASE_WORKER
const operation='draft.read'
const reader={scope:'rattan:draft:read',consent:'read-proposal',act:{sub:'manager',name:'Programme manager',specialist:'partnerships'}}
const draft={id:'studio',proposal:'Consider studio introductions.',assumptions:'Rate undecided.',terms:{holdDays:0}}
const lookup={data:{id:draft.id}}
const sensitive=[{class:'sensitive',facts:{measure:1,kind:'programme draft'}}]

function allowance(limits={max:1,max_per_day:2},action='autonomous',agent=reader.act.sub){
  const document=autonomousPolicy()
  document.rules.push({id:'outside',class:'sensitive',agent,do:'blocked'},
    {id:'within',class:'sensitive',agent,seed:'rattan',do:action,...limits,
      ...(action==='approval'?{approver:['role:owner'],wait:'PT1H'}:{})})
  return document
}

async function usage(s,agent=reader.act.sub){
  const {results}=await s.env.DB.prepare('SELECT classes FROM agent_door_usage WHERE agent=? ORDER BY rowid').bind(agent).all()
  return results.map(row=>JSON.parse(row.classes))
}

async function programme(t){
  // Setup uses a separate agent so the manager starts with zero usage.
  const {s,write,args}=await close(t)
  if(built)t.after(()=>assert.equal(s.outboundRequests,0))
  await write('draft.save',{id:'other',proposal:'Private alternative.'})
  await write('draft.save',draft)
  const add=id=>write('partner.set_membership',{id,name:id,termsId:'terms',acceptedAt:'2026-02-01T00:00:00Z',
    contacts:[{email:id+'@example.test',role:'finance'}],evidence:id+'/terms'})
  const read=()=>s.tool(operation,lookup,reader)
  return {s,add,read,args}
}

async function observations(t,root){
  const rows=[]
  for(const start of [1,2]){
    const {s,add,read}=await programme(t)
    if(root)await s.reopen(root)
    await s.adopt(allowance())
    for(let size=start;size<=2;size++){
      if(size===2)await add('second')
      const {revision,result}=(await s.tool('workspace.read')).structuredContent
      assert.equal(result.partners.length,size)
      const before=await usage(s)
      assert.equal(before.length,size-start)
      const response=await read()
      const after=await usage(s)
      const {disposition,classes}=decision(response)
      t.diagnostic(JSON.stringify({build:root?'base':'current',partners:size,before,
        disposition,classes,error:code(response)??null,after}))
      rows.push({revision,before,after,response,disposition,classes})
    }
  }
  return rows
}

test('One saved draft before and after unrelated roster growth, including a fresh counter at each size',async t=>{
  if(baseline)await observations(t,baseline)
  const rows=await observations(t)
  assert.deepEqual(rows.map(row=>row.disposition),['autonomous','autonomous','autonomous'])
  for(const {revision,before,after,response,classes} of rows){
    assert.deepEqual(classes.map(({class:risk,facts})=>({class:risk,facts})),sensitive)
    assert.equal(response.structuredContent.revision,revision)
    const saved=response.structuredContent.result
    for(const [key,value] of Object.entries(draft))assert.deepEqual(saved[key],value)
    assert.equal(saved.savedBy,'owner@example.test')
    assert.ok(saved.unresolved.some(issue=>issue.field==='rateBps'))
    assert.doesNotMatch(JSON.stringify(saved),/Private alternative|second@example.test/)
    assert.deepEqual(after,[...before,sensitive])
  }
  assert.deepEqual(rows[0].response.structuredContent.result,rows[1].response.structuredContent.result)
})

function refused(reply,expected){
  assert.equal(code(reply),expected)
  assert.equal(reply.structuredContent,undefined)
  assert.doesNotMatch(JSON.stringify(reply),/Consider studio|Rate undecided|Private alternative|referrals@example.test/)
}

test('Only a saved draft qualifies and each fresh read consumes the shared daily allowance',async t=>{
  const {s,add,read}=await programme(t)
  for(let i=2;i<=10;i++)await add('partner-'+i)
  const unanswered=autonomousPolicy()
  unanswered.rules=[{id:'standard',class:'standard',do:'autonomous'}]
  await s.adopt(unanswered)
  refused(await read(),'policy_unset')
  await s.adopt(allowance({max:0}))
  const blocked=await read()
  refused(blocked,'policy_blocked')
  assert.deepEqual((await withheldClasses(s, blocked))[0].facts,sensitive[0].facts)
  await s.adopt(allowance({max:1,max_per_day:1}))
  for(const data of [{},{id:42},{id:'absent'},{id:['studio','other']},{...lookup.data,measure:0},
    {...lookup.data,partnerId:'agency'},{...lookup.data,facts:{measure:1}},{...lookup.data,limit:1}]){
    const invalid=await s.tool(operation,{data},reader)
    refused(invalid,'invalid_arguments')
    assert.equal(decision(invalid),null)
  }
  assert.deepEqual(await usage(s),[])
  const first=await read()
  assert.equal(first.structuredContent.result.proposal,draft.proposal)
  await s.reopen()
  refused(await read(),'policy_blocked')
  assert.deepEqual(await usage(s),[sensitive])
  await s.adopt(allowance())
  const results=await Promise.all([read(),read()])
  assert.deepEqual(results.map(r=>decision(r).disposition).sort(),['autonomous','blocked'])
  assert.deepEqual(results.find(r=>r.structuredContent).structuredContent,first.structuredContent)
  refused(results.find(r=>r.isError),'policy_blocked')
  refused(await s.tool(operation,{data:{id:'other'}},reader),'policy_blocked')
  assert.deepEqual(await usage(s),[sensitive,sensitive])
  const audit=await (await s.send('/agents/api/audit?agent=manager',undefined,{cookie:s.cookie})).json()
  assert.equal(audit.differs_from_policy,0)
  assert.equal(audit.rows.filter(row=>row.outcome==='done').length,2)
})

test('Draft IDs and count hints cannot narrow company reads, saves or payout operations',async t=>{
  const {s,add,args,read}=await programme(t)
  await add('second')
  await add('third')
  await s.adopt(allowance())
  const hints={...lookup.data,measure:1,kind:'programme draft',tool:'draft.read',limit:1}
  const call=(name,input,scope)=>s.tool(name,input,{...reader,scope:'rattan:'+scope})
  for(const [name,input,scope] of [
    ['workspace.read',lookup,'workspace:read'],
    ['workspace.read',{data:hints},'workspace:read'],
    ['programme.read',lookup,'programme:read'],
    ['partner.read',{},'partner:read'],
    ['partner.read',{data:hints},'partner:read'],
    ['partner.read',{data:{partnerId:'agency'}},'partner:read'],
    ['report.run',{data:{mode:'live',...hints}},'report:read'],
    ['report.export',{data:{mode:'live'}},'report:read'],
    ['draft.save',args(draft),'draft:manage'],
    ['payout.record_receipts',args(event(draft.id,100)),'payout:manage'],
    ['payout.prepare',args({id:draft.id,partnerId:'agency',mode:'live',cutoff:'2026-03-01'}),'payout:manage'],
  ]){
    const reply=await call(name,input,scope)
    refused(reply,'policy_blocked')
    assert.deepEqual((await withheldClasses(s, reply)).find(c=>c.class==='sensitive').facts,{measure:3,kind:'partner records'},name)
  }
  const inspect=data=>call('payout.export',args(data),'payout:inspect')
  refused(await inspect(lookup.data),'invalid_arguments')
  refused(await inspect({...hints,id:'close'}),'invalid_arguments')
  refused(await s.tool('payout.export',args({id:'close'}),reader),403)
  assert.deepEqual(await usage(s),[])
  const statement=await inspect({id:'close'})
  assert.equal(statement.structuredContent.result.id,'close')
  assert.deepEqual(decision(statement).classes[0].facts,{measure:1,kind:'payout statement'})
  assert.equal((await read()).structuredContent.result.id,draft.id)
  refused(await read(),'policy_blocked')
  assert.deepEqual(await usage(s),[[{class:'sensitive',facts:{measure:1,kind:'payout statement'}}],sensitive])
})

test('An approval charges once and each resume checks current visibility and policy', independentWithdrawals(async (t, ending) => {
  const {s,add,read}=await programme(t)
  await add('second')
  const policy=allowance({max:1,max_per_day:2},'approval')
  await s.adopt(policy)
  const hold=async()=>{
    const pending=await read()
    assert.equal(pending.resultType,'input_required')
    assert.equal(pending.structuredContent,undefined)
    const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
    const owner={cookie:s.cookie}
    const {approval}=await (await s.send(path,undefined,owner)).json()
    assert.deepEqual(approval.classes,sensitive)
    assert.deepEqual(approval.summary.arguments,lookup)
    const {revision,summary_sha256}=approval
    return {
      decide:async action=>(await (await s.send(path+'/'+action,{revision,summary_sha256},owner)).json()).approval,
      resume:(args=lookup)=>s.tool(operation,args,reader,undefined,pending.requestState),
    }
  }
  const refusedRead=await hold()
  assert.equal((await refusedRead.decide('reject')).state,'rejected')
  const held=await hold()
  await add('third')
  await s.reopen()
  refused(await refusedRead.resume(),'approval_rejected')
  assert.deepEqual(await usage(s),[])
  assert.equal((await held.decide('approve')).state,'executed')
  assert.deepEqual(await usage(s),[sensitive])
  const result=(await held.resume()).structuredContent
  assert.equal(result.result.proposal,draft.proposal)
  refused(await held.resume({data:{id:'other'}}),'invalid_arguments')
  await add('fourth')
  assert.deepEqual((await held.resume()).structuredContent,{revision:result.revision+1,result:result.result})
  // A newer policy that still allows the read serves its receipt; one that no longer does refuses it.
  await s.adopt(allowance({max:1,max_per_day:5}))
  assert.deepEqual((await held.resume()).structuredContent.result,result.result)
  await s.adopt(allowance({max:1,max_per_day:1}))
  refused(await held.resume(),'policy_blocked')
  await s.adopt(policy,{paused:true})
  refused(await held.resume(),'agents_paused')
  if (ending !== 'stop') {
    const revoked = withdrawal(ending, reader)
    await s.adopt(policy,{revoked})
    for(const call of [read,held.resume])refused(await call(),401)
  } else {
    await s.adopt(policy)
    await s.roster(null,true)
    refused(await held.resume(),401)
  }
  assert.deepEqual(await usage(s),[sensitive])
}))

test('The owner page, exact signed delegation, partner exclusion, demotion and Stop survive roster growth',async t=>{
  const {s,add,read}=await programme(t)
  await add('stella')
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  const {ops,partner,roster,authorize}=await computers(s,pairs)
  const page=cookie=>s.request(new Request(origin+'/app/drafts',{headers:cookie?{cookie}:{}}))
  await roster('admin','admin')
  await s.adopt(allowance({max:1},'autonomous',ops.token.act.sub))
  assert.equal((await page()).status,303)
  for(const person of [ops,partner])assert.equal((await page(person.cookie)).status,403)
  const pair=pairs['rattan.draft.read']
  refused(await s.tool(operation,lookup,{...partner.token,scope:pair.join(' ')}),'forbidden')
  refused(await s.tool(operation,lookup,{...ops.token,scope:pair[0]}),'forbidden')
  refused(await s.tool(operation,lookup,{...ops.token,scope:pair[1]}),403)
  const delegated=await authorize(operation)
  const response=await delegated(lookup)
  assert.equal(response.structuredContent.result.savedBy,'owner@example.test')
  await roster('member')
  refused(await delegated(lookup),'forbidden')
  assert.deepEqual(await usage(s,ops.token.act.sub),[sensitive])
  assert.deepEqual(await usage(s,partner.token.act.sub),[])
  await s.roster(null,true)
  await s.reopen()
  refused(await read(),401)
  refused(await delegated(lookup),401)
  assert.ok((await (await page(s.cookie)).text()).includes(draft.proposal))
})

test('A retained review keeps its original cost across restart, upgrade and rollback',async t=>{
  const {s,add,read}=await programme(t)
  await add('second')
  if(baseline)await s.reopen(baseline)
  const policy=allowance({max:2},'review')
  policy.reviewers=['role:owner']
  await s.adopt(policy)
  const previous=await read()
  const previousFacts=decision(previous).classes[0].facts
  assert.equal(previous.structuredContent.result.proposal,draft.proposal)
  const reviews=async()=>(await (await s.send('/agents/api/reviews',undefined,{cookie:s.cookie})).json()).reviews
  const original=await reviews()
  assert.equal(original.length,1)
  assert.deepEqual(original[0].classes,[{class:'sensitive',facts:previousFacts}])
  await s.reopen()
  await s.adopt(allowance({max:1,max_per_day:previousFacts.measure+1}))
  const next=await read()
  assert.deepEqual(next.structuredContent,previous.structuredContent)
  const history=[original[0].classes,sensitive]
  for(const root of baseline?[baseline,undefined]:[undefined]){
    await s.reopen(root)
    refused(await read(),'policy_blocked')
    assert.deepEqual(await reviews(),original)
    assert.deepEqual(await usage(s),history)
    const page=await s.request(new Request(origin+'/app/drafts',{headers:{cookie:s.cookie}}))
    assert.equal(page.status,200)
    assert.ok((await page.text()).includes(draft.proposal))
  }
})
