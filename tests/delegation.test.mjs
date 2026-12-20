import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {installation} from './installation.mjs'
import {autonomousPolicy} from './agent-signing.mjs'
import {member,offerFormRevision,prepareOffer} from './recipient.mjs'
import {example,post} from './close.mjs'

const code=r=>r._meta?.['com.runeditrun/error']?.code??r.status
const now=()=>new Date().toISOString()
const write=(data,revision)=>({data,revision,idempotency_key:crypto.randomUUID()})
const lookup='claim.read_crm', link='claim.link_crm', claimId='CRM-672', saleId='payment-408'

async function company(t){
  const dir=mkdtempSync(join(tmpdir(),'rattan-policy-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const worker=process.env.RATTAN_BUILT_WORKER==='1'?(await import('./worker.mjs')).workerStore:undefined
  const s=await installation(t,join(dir,'store'),worker)
  await s.adopt(autonomousPolicy())
  const ops=await member(s,'ops'), partner=await member(s,'stella')
  const roster=(role='admin',outside='member')=>s.roster({ops:role,stella:outside})
  await roster()
  const {tools}=await s.call('tools/list',{},ops.token)
  assert.match(tools.find(t=>t.name==='rattan.claim.read_crm').description,/rattan:company:claim\.read_crm/)
  const scopes=new Map(tools.map(t=>[t.name,t._meta['com.runeditrun/scope']]))
  const call=(name,args,who=ops.token)=>s.tool(name,args,{...who,
    scope:scopes.get('rattan.'+name)+' rattan:company:'+name})
  const {offer,programme,revision,url}=await prepareOffer(s,{holdDays:0,minimum:0},call)
  const read=async(name,data={})=>{
    const r=await call(name,{data})
    assert.ok(r.structuredContent,name+' '+code(r))
    return r.structuredContent
  }
  return {...s,ops,partner,roster,call,read,offer,programme,revision,url,stop:()=>s.roster({},true)}
}

test('Signed delegation prepares an offer without assent or delivery and respects the company window',async t=>{
  const s=await company(t)
  const {offer,partner,call,read,revision}=s
  const data={inviteId:offer.id}
  assert.equal((await read('partner.read',data)).result.source.deliveryStatus,'prepared')
  assert.equal(code(await call('programme.publish',write(s.programme,revision))),'forbidden')
  assert.equal(code(await call('partner.invite',write({...offer,id:'self',email:' OPS@EXAMPLE.TEST '},revision))),'self_escalation')
  const assent={data:{...data,termsId:offer.termsId}}
  assert.equal(code(await call('partner.record_acceptance',assent)),'forbidden')
  assert.equal(code(await s.tool('partner.record_acceptance',assent,partner.token)),'invalid_arguments')
  const version=await offerFormRevision(s,partner.cookie,s.url)
  const path=new URL(s.url)
  assert.equal((await s.request(post(path.pathname+path.search,partner.cookie,{termsId:offer.termsId,revision:version}))).status,303)
  const receipt=(await s.tool('partner.record_acceptance',assent,partner.token)).structuredContent.result
  const accepted=await read('partner.read',data)
  assert.equal(accepted.result.acceptance.actor,partner.token.email)
  assert.equal(accepted.result.acceptance.evidence,receipt.evidence)
  assert.deepEqual(accepted.result.history,[])
  assert.equal((await read('workspace.revision')).revision,accepted.revision)
  assert.equal((await read('programme.preview')).result.status,'unresolved')
  const draft={id:'proposal',proposal:'Discuss a second track'}
  const saved=await call('draft.save',write(draft,accepted.revision))
  assert.equal((await read('draft.read',{id:draft.id})).result.savedBy,s.ops.token.email)
  const close=window=>call('claim.reconcile_shadow',write({...example,window},saved.structuredContent.revision))
  assert.equal(code(await close('2')),'invalid_arguments')
  assert.equal((await close('730')).structuredContent.revision,saved.structuredContent.revision+1)
})

const subject={customer:'account-841',offering:'Annual'}
const crm={data:{claimId}}
async function qualified(t){
  const s=await company(t)
  const {partnerId:id,name,termsId,email}=s.offer
  let revision=s.revision
  const save=async(name,data,at=revision)=>{
    const r=await s.call(name,write(data,at))
    assert.ok(r.structuredContent,name+' '+code(r))
    revision=r.structuredContent.revision
    return r.structuredContent.result
  }
  await save('partner.set_membership',{id,name,termsId,contacts:[{email,role:'sales'}],
    evidence:'agreement/1',acceptedAt:'2026-02-01T00:00:00Z'})
  const intro={...subject,partnerId:id,id:claimId,actor:email,kind:'introduction',occurredAt:'2026-02-02T12:00:00Z'}
  await save('claim.draft',intro)
  const record=await save('claim.record',{...intro,evidence:'source/intro'})
  assert.deepEqual([record.actor,record.recordedBy],[email,s.ops.token.email])
  assert.equal(code(await s.call(link,write({claimId},revision))),'invalid_arguments')
  await save('claim.record',{id:'q',claimId,status:'qualified',occurredAt:'2026-02-03T12:00:00Z',evidence:'source/q'})
  return {...s,save,revision}
}

const proof=ref=>({claimId,externalRef:ref,readBackRef:ref,deliveryEvidence:'delivery/'+ref,
  readBackEvidence:'fetch/'+ref,readBackAt:now()})
const withdrawal={claimId,expectedRef:'opp/999',action:'withdraw',reason:'Wrong account'}

test('A delegated CRM correction survives restart with the dispute, commission and settlement intact',async t=>{
  const {read,save,call,tool,partner,offer,reopen,revision,ops}=await qualified(t)
  assert.equal((await read(lookup,crm.data)).result.status,'unlinked')
  const prepare=write({claimId},revision)
  const packet=(await call(link,prepare)).structuredContent.result
  assert.equal(packet.status,'prepared')
  assert.equal('contactEmail' in packet,false)
  const first=await save(link,proof('opp/999'))
  assert.equal(first.recordedBy,ops.token.email)
  await save('partner.set_membership',{id:'other',name:'Other',termsId:offer.termsId,contacts:[{email:'other@example.test',role:'sales'}],
    evidence:'agreement/2',acceptedAt:'2026-02-01T00:00:00Z'})
  await save('claim.record',{...subject,id:'competing',actor:'other@example.test',partnerId:'other',kind:'registration',
    occurredAt:'2026-02-02T10:00:00Z',evidence:'private/2'})
  await save('source.reconcile',{facts:[{...subject,id:saleId,saleId,occurredAt:'2026-02-04T00:00:00Z',
    kind:'sale',mode:'live',cents:10000,evidence:'sale/408'}]})
  assert.equal((await save('claim.resolve',{saleId})).claimId,'competing')
  const own={saleId,partnerId:offer.partnerId}
  const scoped=await tool('claim.explain',{data:own},partner.token)
  const dispute=write({...own,claimId,evidence:'partner/review'},scoped.structuredContent.revision)
  const receipt=(await tool('claim.record_dispute',dispute,partner.token)).structuredContent.result
  assert.equal(receipt.actor,partner.token.email)
  assert.doesNotMatch(JSON.stringify(scoped),/competing|private\/2|opp\/999/)
  const ruling=await read('claim.explain',{saleId})
  assert.deepEqual(ruling.result.disputes,[receipt])
  assert.equal((await save('claim.resolve',{saleId,claimId,evidenceId:claimId},ruling.revision)).claimId,claimId)
  assert.equal((await read('commission.preview',{saleId})).result.lines[0].cents,2000)
  await save('commission.reconcile',{})
  await save('payout.prepare',{partnerId:offer.partnerId,id:'batch',mode:'live',cutoff:now()})
  await save('payout.record_receipts',{id:'receipt',batchId:'batch',status:'settled',cents:2000,
    evidence:'journal/408',occurredAt:now()})
  const evidence=async()=>{
    const {lines,balances,receipts,totals}= (await read('report.run')).result
    return {lines,balances,receipts,totals,credit:(await read('claim.explain',{saleId})).result,
      commission:(await read('commission.explain',{saleId})).result}
  }
  const before=await evidence()
  assert.deepEqual(before.credit.history.map(r=>r.claimId),['competing',claimId])
  assert.deepEqual([before.balances.settledCents,before.balances.pendingCents,before.totals.qualifiedCount],[2000,0,1])
  const linked=await read(lookup,crm.data)
  const undo=write(withdrawal,linked.revision)
  const marker=(await call(link,undo)).structuredContent.result
  const pending=await read(lookup,crm.data)
  assert.equal(pending.result.current,null)
  const fix=write({...withdrawal,action:'correct',reason:'Host matched account 841 and Annual',...proof('opp/841')},pending.revision)
  assert.equal(code(await call(link,write({...fix.data,readBackAt:marker.recordedAt},pending.revision))),'invalid_arguments')
  await call(link,fix) // Lost acknowledgement
  await reopen()
  const current=(await call(link,fix)).structuredContent.result
  assert.equal(current.externalRef,'opp/841')
  assert.deepEqual((await call(link,undo)).structuredContent.result,marker)
  assert.equal(code(await call(link,prepare)),'revision_conflict')
  assert.deepEqual((await read(lookup,crm.data)).result,{claimId,status:'linked',current,history:[first,marker,current]})
  assert.deepEqual(await evidence(),before)
  if(process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_POLICY_BASE){
    await reopen(process.env.RATTAN_POLICY_BASE)
    assert.equal(code(await call(lookup,crm)),'forbidden')
    assert.equal(code(await call(link,fix)),'forbidden')
    assert.deepEqual((await tool(lookup,crm)).structuredContent.result.current,current)
    assert.deepEqual((await tool('report.run')).structuredContent.result.receipts,before.receipts)
    await reopen()
    assert.deepEqual(await evidence(),before)
  }
})

test('Company review and approval, restriction, revocation and Stop apply to signed CRM calls and replay',async t=>{
  const {call,tool,adopt,send,ops,partner,cookie,revision,roster,stop}=await qualified(t)
  const args=write(proof('opp/999'),revision)
  const read=()=>call(lookup,crm)
  const record=()=>call(link,args)
  const legacy={...ops.token,scope:'rattan:claim:read rattan:claim:manage'}
  assert.equal(code(await tool(lookup,crm,legacy)),'forbidden')
  assert.equal(code(await tool(link,args,legacy)),'forbidden')
  assert.equal(code(await tool(link,args,{...ops.token,scope:'rattan:claim:manage rattan:company:claim.record'})),'forbidden')
  assert.equal(code(await tool(link,args,{...ops.token,scope:'rattan:claim:read rattan:company:claim.link_crm'})),403)
  assert.equal(code(await call(lookup,crm,partner.token)),'forbidden')
  await roster('admin','admin')
  assert.equal(code(await call(link,args,partner.token)),'forbidden')
  const metadata=await (await send('/.well-known/oauth-protected-resource/mcp')).json()
  assert.ok(metadata.scopes_supported.includes('rattan:company:claim.read_crm'))
  assert.ok(!metadata.scopes_supported.includes('rattan:company:programme.publish'))

  const policy=autonomousPolicy()
  policy.rules=[{id:'read',class:'sensitive',do:'review'}]
  policy.reviewers=['role:owner']
  await adopt(policy)
  assert.ok((await read())._meta['com.runeditrun/review'])
  assert.equal(code(await record()),'policy_unset')
  policy.rules.push({id:'live',class:'live',do:'autonomous'},
    {id:'crm',class:'external',do:'approval',approver:['role:owner'],wait:'PT1H'})
  await adopt(policy)
  const held=await record()
  assert.equal(held.resultType,'input_required')
  assert.equal((await read()).structuredContent.result.status,'unlinked')
  const approve=async(pending,as)=>{
    const path='/agents/api/approvals/'+pending._meta['com.runeditrun/approval'].id
    const {approval}=await (await send(path,undefined,{cookie})).json()
    assert.equal(approval.summary.target.id,claimId)
    return send(path+'/approve',{revision:approval.revision,summary_sha256:approval.summary_sha256},{cookie:as})
  }
  assert.equal((await approve(held,ops.cookie)).status,403)
  assert.equal((await approve(held,cookie)).status,200)
  assert.equal((await record()).structuredContent.result.status,'linked')
  assert.equal((await read()).structuredContent.revision,revision+1)

  const pending=await call(link,write(withdrawal,revision+1))
  await roster('member')
  assert.equal((await (await approve(pending,cookie)).json()).approval.state,'refused')
  await roster()
  assert.equal((await read()).structuredContent.result.current.externalRef,'opp/999')
  const blocked=autonomousPolicy()
  blocked.rules.push({id:'restrict',class:'sensitive',do:'blocked'})
  await adopt(blocked)
  for(const action of [read,record])assert.equal(code(await action()),'policy_blocked')
  await adopt(autonomousPolicy(),{paused:true})
  assert.equal(code(await record()),'agents_paused')
  await adopt(autonomousPolicy())
  await roster('member')
  for(const action of [read,record])assert.equal(code(await action()),'forbidden')
  await roster()
  await adopt(autonomousPolicy(),{revoked:{agents:[],consents:['consent']}})
  for(const action of [read,record])assert.equal(code(await action()),401)
  await adopt(autonomousPolicy(),{revoked:{agents:[ops.token.act.sub],consents:[]}})
  assert.equal(code(await record()),401)
  await adopt(autonomousPolicy())
  assert.ok((await read()).structuredContent)
  assert.ok((await tool(lookup,crm)).structuredContent)
  await stop()
  for(const action of [read,record])assert.equal(code(await action()),401)
  assert.equal(code(await tool(lookup,crm)),401)
})
