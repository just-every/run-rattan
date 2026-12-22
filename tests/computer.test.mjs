import { withdrawnApproval } from './policy-evidence.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {autonomousPolicy,seconds} from './agent-signing.mjs'
import {companyStore,computers} from './computer.mjs'
import {origin} from './close.mjs'

const code=r=>r._meta?.['com.runeditrun/error']?.code??r.status
const draft=id=>({data:{id,proposal:'Check referral terms'},revision:0,idempotency_key:crypto.randomUUID()})

async function setup(t,rosterInstallation){
  const s=await companyStore(t,rosterInstallation)
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  const computer=await computers(s,pairs)
  await computer.roster()
  return {...s,...computer,pairs,ownerOnly:()=>s.roster(null),stop:()=>s.roster([],true)}
}

test('The same signed pair follows the computer sponsor’s live roster while the owner still needs only the primary',async t=>{
  const s=await companyStore(t)
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  const {ops,roster,authorize,withoutId}=await computers(s,pairs)
  const policy=autonomousPolicy()
  policy.rules.push({id:'inspect',class:'standard',do:'review'})
  policy.reviewers=['role:owner']
  await s.adopt(policy)
  const args=draft('private')
  const save=await authorize('draft.save')
  assert.equal(code(await save(args)),'forbidden')
  const pair=pairs['rattan.draft.save']
  const scope=pair.join(' ')
  const rpc=await s.authorize({...ops.token,scope})
  const listed=async()=>(await rpc('tools/list',{})).tools.map(t=>t.name)
  assert.deepEqual(await listed(),[])
  assert.equal(code(await s.tool('draft.save',args,{...ops.token,scope,sub:ops.operator.id})),401)
  assert.equal(code(await s.tool('draft.save',args,{...ops.token,scope,email:'different@example.test'})),401)
  await roster()
  assert.deepEqual(await listed(),['rattan.draft.save'])
  for(const grant of [...pair,pair[0]+' '+pairs['rattan.draft.read'][1]]){
    assert.deepEqual((await s.call('tools/list',{},{...ops.token,scope:grant})).tools,[])
    assert.equal(code(await s.tool('draft.save',args,{...ops.token,scope:grant})),grant===pair[1]?403:'forbidden')
  }
  const saved=await save(args)
  assert.equal(saved.structuredContent.revision,1)
  const id=saved._meta['com.runeditrun/review'].id
  const {reviews}=await (await s.send('/agents/api/reviews',undefined,{cookie:s.cookie})).json()
  assert.deepEqual(reviews.find(r=>r.id===id).prepared_by,{agent:ops.token.act.name,for:ops.operator.displayName})
  await roster('member')
  assert.deepEqual(await listed(),[])
  assert.equal(code(await save(args)),'forbidden')

  // With no sponsor override the signer binds the installation owner.
  const owner={act:{sub:'computer-51',name:'Owner computer'}}
  const read={data:{id:args.data.id}}
  const [primary,extra]=pairs['rattan.draft.read']
  const first=await s.tool('draft.read',read,{...owner,scope:primary})
  assert.equal(first.structuredContent.result.savedBy,ops.operator.email)
  const both=await s.tool('draft.read',read,{...owner,scope:[primary,extra].join(' ')})
  assert.deepEqual(both.structuredContent,first.structuredContent)

  // Elect an editor for an owner write. A retained ID without current signed
  // confirmation must grant neither company access nor the editor review.
  await roster()
  policy.reviewers=['role:editor']
  await s.adopt(policy)
  const submitted=await s.tool('draft.save',{...draft('review'),revision:1},{...owner,scope:'rattan:draft:manage'})
  const review=submitted._meta['com.runeditrun/review'].id
  const elected=async()=> (await (await s.send('/agents/api/reviews',undefined,{cookie:ops.cookie})).json()).reviews.some(r=>r.id===review)
  assert.equal(await elected(),true)
  await withoutId()
  assert.deepEqual(await listed(),[])
  assert.equal(await elected(),false)
  assert.equal(code(await save(args)),'forbidden')
  await roster()
  assert.equal(await elected(),true)
  await s.roster(null)
  await s.reopen()
  assert.deepEqual(await listed(),[])
  assert.equal(await elected(),false)
  assert.equal(code(await save(args)),'forbidden')
})

test('Delegation requires the roster and policy to identify the same installation',async t=>{
  const {adopt,call}=await setup(t,'another-installation')
  await assert.rejects(adopt(autonomousPolicy()),/policy_stale/)
  assert.equal(code(await call('workspace.revision',{})),401)
  assert.equal(code(await call('draft.save',draft('elsewhere'))),401)
})

async function held(s,args,submit){
  const pending=await submit(args)
  assert.equal(pending.resultType,'input_required')
  const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
  const {approval}=await (await s.send(path,undefined,{cookie:s.cookie})).json()
  assert.equal(approval.prepared_by.agent.id,s.ops.token.act.sub)
  assert.equal(approval.prepared_by.for.id,s.ops.operator.id)
  assert.equal(approval.summary.target.id,args.data.id)
  const {revision,summary_sha256}=approval
  return {
    approve:()=>s.send(path+'/approve',{revision,summary_sha256},{cookie:s.cookie}),
    resume:()=>s.call('draft.save',args,pending.requestState),
  }
}

function draftPolicy(){
  const policy=autonomousPolicy()
  policy.rules=[{id:'read',class:'sensitive',do:'autonomous'},
    {id:'save',class:'standard',do:'approval',approver:['role:owner'],wait:'PT1H'}]
  return policy
}

test('A draft hold outlives the bearer that asked and saves once after restart',async t=>{
  const s=await setup(t)
  await s.adopt(draftPolicy())
  const original=draft('retained')
  const [primary]=s.pairs['rattan.draft.save']
  assert.equal(code(await s.tool('draft.save',original,{...s.ops.token,scope:primary})),'forbidden')
  const exp=seconds()+3
  const submit=await s.authorize('draft.save',exp)
  const retained=await held(s,original,submit)
  await s.reopen()
  await delay(Math.max(0,exp*1000-Date.now()+50))
  assert.equal(code(await submit(original)),401)
  // The request waits for its person, not for the key that asked.
  assert.equal((await (await retained.approve()).json()).approval.state,'executed')
  assert.deepEqual((await retained.resume()).structuredContent,{revision:1,result:{id:original.data.id}})
  assert.deepEqual((await retained.resume()).structuredContent,{revision:1,result:{id:original.data.id}})
  // Another draft still needs the full pair and its own decision.
  const args={...draft('new-draft'),revision:1}
  const pending=await held(s,args,await s.authorize('draft.save'))
  assert.equal(code(await s.tool('draft.save',args,{...s.ops.token,scope:primary})),'forbidden')
  const {approval}=await (await pending.approve()).json()
  assert.equal(approval.state,'executed')
  const result=await pending.resume()
  assert.deepEqual(result.structuredContent,{revision:2,result:{id:args.data.id}})
  assert.deepEqual(result._meta['com.runeditrun/receipt'].prepared_by,approval.prepared_by)
  const read=await s.call('draft.read',{data:{id:args.data.id}})
  assert.equal(read.structuredContent.result.savedBy,s.ops.operator.email)
  assert.equal(code(await s.tool('draft.save',args,{...s.ops.token,scope:primary})),'forbidden')
  await s.roster('member')
  assert.equal(code(await pending.resume()),'forbidden')
  const owner=await s.tool('draft.read',{data:{id:args.data.id}},{scope:s.pairs['rattan.draft.read'][0]})
  assert.deepEqual(owner.structuredContent,read.structuredContent)
})

test('Removal, policy restriction, consent withdrawal and Stop each prevent a held computer write after restart',async t=>{
  const s=await setup(t)
  const policy=draftPolicy()
  await s.adopt(policy)
  const hold=async id=>held(s,draft(id),await s.authorize('draft.save'))
  const refused=async pending=>{
    await s.reopen()
    const {approval}=await (await pending.approve()).json()
    assert.equal(approval.state,'refused')
  }
  const unsupported=await hold('unsupported')
  // Settings can retain native team bindings when the issuer stops supplying a roster.
  await s.ownerOnly()
  await refused(unsupported)
  assert.equal(code(await s.call('workspace.revision',{})),'forbidden')
  assert.equal(code(await unsupported.resume()),'forbidden')
  await s.roster()
  const demoted=await hold('demoted')
  await s.roster('member')
  await refused(demoted)
  assert.equal(code(await demoted.resume()),'forbidden')
  await s.roster()

  const removed=await hold('removed')
  await s.remove()
  await refused(removed)
  assert.equal(code(await removed.resume()),401)
  await s.roster()
  assert.equal((await removed.resume()).isError,true)

  const restricted=await hold('restricted')
  const block=draftPolicy()
  block.rules[1]={id:'closed',class:'standard',do:'blocked'}
  await s.adopt(block)
  await refused(restricted)
  assert.equal(code(await restricted.resume()),'policy_blocked')
  await s.adopt(policy)

  const withdrawn=await hold('withdrawn')
  await s.adopt(policy,{revoked:{agents:[],consents:[s.ops.token.consent]}})
  await s.reopen()
  await withdrawnApproval(await withdrawn.approve())
  assert.equal(code(await withdrawn.resume()),401)
  await s.adopt(policy,{revoked:{agents:[],consents:[s.ops.token.consent]}})
  await withdrawnApproval(await withdrawn.approve())
  assert.equal((await s.tool('programme.preview',{},{scope:'rattan:programme:read'})).structuredContent.revision,0)

  s.ops.token.consent='renewed'
  const stopped=await hold('stopped')
  await s.stop()
  await s.reopen()
  assert.equal((await stopped.approve()).status,403)
  assert.equal(code(await stopped.resume()),401)
  const view=await s.request(new Request(origin+'/app/drafts',{headers:{cookie:s.cookie}}))
  assert.equal(view.status,200)
  assert.doesNotMatch(await view.text(),/Check referral terms/)
})

test('Owner-only Business settings keep the executor separate from the sponsor across Stop',async t=>{
  const s=await companyStore(t)
  const policy=autonomousPolicy()
  policy.rules.push({id:'inspect',class:'standard',do:'review'})
  policy.reviewers=['role:owner']
  await s.adopt(policy)
  const {rattan_company_scopes:pairs}=await (await s.send('/.well-known/oauth-protected-resource/mcp')).json()
  const [save,extra]=pairs['rattan.draft.save']
  const [read]=pairs['rattan.draft.read']
  const act={sub:'executor-407',name:'Operations admin'}
  const owner=scope=>({act,scope})
  const list=async scope=>(await s.call('tools/list',{},owner(scope))).tools.map(tool=>tool.name)
  assert.deepEqual(await list(extra),[])
  assert.deepEqual(await list(save),['rattan.draft.save'])
  assert.deepEqual(await list(read),['rattan.draft.read'])
  assert.deepEqual(await list(save+' '+extra),await list(save))
  const args=draft('owner-only')
  assert.equal(code(await s.tool('draft.save',args,owner(extra))),403)
  const result=await s.tool('draft.save',args,owner(save))
  assert.equal(result.structuredContent.revision,1)
  const {reviews}=await (await s.send('/agents/api/reviews',undefined,{cookie:s.cookie})).json()
  const review=reviews.find(r=>r.id===result._meta['com.runeditrun/review'].id)
  assert.deepEqual(review.prepared_by,{agent:act.name,for:'Owner'})
  const lookup={data:{id:args.data.id}}
  const fetchDraft=()=>s.tool('draft.read',lookup,owner(read))
  assert.equal((await fetchDraft()).structuredContent.result.savedBy,'owner@example.test')
  // A name, the executor ID or the owner's verified address cannot bind a staff subject.
  const paired=owner(pairs['rattan.draft.read'].join(' '))
  for(const sub of [act.sub,act.name,'owner@example.test','person-407']){
    assert.equal(code(await s.tool('draft.read',lookup,{...paired,sub})),401)
  }
  assert.equal(code(await s.tool('draft.read',lookup,{...paired,email:'ops@example.test'})),401)
  assert.deepEqual((await s.tool('draft.read',lookup,paired)).structuredContent,(await fetchDraft()).structuredContent)
  await s.roster(null,true)
  const stopped=async root=>{
    await s.reopen(root)
    assert.equal(code(await fetchDraft()),401)
    assert.equal(code(await s.tool('draft.save',args,owner(save+' '+extra))),401)
    const view=await s.request(new Request(origin+'/app/drafts',{headers:{cookie:s.cookie}}))
    assert.equal(view.status,200)
    assert.match(await view.text(),/Check referral terms/)
  }
  if(process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_POLICY_BASE)await stopped(process.env.RATTAN_POLICY_BASE)
  await stopped()
})
