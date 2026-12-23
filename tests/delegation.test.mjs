import { independentWithdrawals, withdrawal as revocation } from './policy-evidence.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {autonomousPolicy} from './agent-signing.mjs'
import {companyStore,computers} from './computer.mjs'
import {offerFormRevision,prepareOffer} from './recipient.mjs'
import {example,origin,post} from './close.mjs'

const code=r=>r._meta?.['com.runeditrun/error']?.code??r.status
const now=()=>new Date().toISOString()
const write=(data,revision)=>({data,revision,idempotency_key:crypto.randomUUID()})
const lookup='claim.read_crm', link='claim.link_crm', claimId='CRM-672', saleId='payment-408'

async function company(t){
  const s=await companyStore(t)
  const challenge=await s.send('/mcp',{})
  assert.equal(challenge.status,401)
  const path='/.well-known/oauth-protected-resource/mcp'
  assert.ok(challenge.headers.get('www-authenticate').includes('resource_metadata="'+origin+path+'"'))
  const metadata=await (await s.send(path)).json()
  assert.deepEqual(await (await s.send('/.well-known/oauth-protected-resource')).json(),metadata)
  assert.equal(metadata.resource,origin+'/mcp')
  assert.deepEqual(metadata.authorization_servers,['https://business.test'])
  const {scopes_supported:supported,rattan_company_scopes:pairs}=metadata
  assert.deepEqual(supported,[...new Set(supported)].sort())
  assert.deepEqual(pairs['rattan.claim.read_crm'],['rattan:claim:read','rattan:company:claim.read_crm'])
  assert.deepEqual(pairs['rattan.claim.link_crm'],['rattan:claim:manage','rattan:company:claim.link_crm'])

  await s.adopt(autonomousPolicy())
  const {ops,partner,roster,call}=await computers(s,pairs)
  await roster()
  // Owner primaries and delegated pairs discover the same company tools except publication.
  const grants=supported.filter(scope=>scope.startsWith('rattan:')).join(' ')
  const discover=(method='tools/list',scope)=>s.call(method,{},{...ops.token,scope:scope??grants})
  assert.deepEqual((await discover('tools/list','')).tools,[])
  assert.match((await discover('server/discover')).instructions,/rattan_company_scopes/)
  const {tools}=await s.call('tools/list',{})
  assert.deepEqual((await s.call('tools/list',{},ops.token)).tools,[])
  assert.deepEqual((await discover()).tools.map(t=>t.name).sort(),Object.keys(pairs).sort())
  assert.deepEqual((await discover('tools/list','events:read')).tools.map(t=>t.name),['rattan.events.list'])
  assert.match(tools.find(t=>t.name==='rattan.claim.read_crm').description,/rattan:company:claim\.read_crm/)
  const scopes=new Map(tools.map(t=>[t.name,t._meta['com.runeditrun/scope']]))
  assert.ok(scopes.has('rattan.programme.publish'))
  const reserved=['rattan.programme.publish','rattan.partner.record_acceptance','rattan.claim.record_dispute']
  assert.ok(!scopes.has('rattan.partner.record_acceptance')&&!scopes.has('rattan.claim.record_dispute'))
  for(const primary of new Set(scopes.values())){
    const page=await s.call('tools/list',{},{scope:primary})
    assert.deepEqual(page.tools.map(t=>t.name),tools.filter(t=>scopes.get(t.name)===primary).map(t=>t.name))
  }
  assert.deepEqual(Object.keys(pairs).sort(),[...scopes.keys()].filter(name=>!reserved.includes(name)).sort())
  for(const [name,pair] of Object.entries(pairs)){
    assert.equal(pair.length,2)
    assert.equal(pair[0],scopes.get(name))
    assert.ok(pair.every(scope=>supported.includes(scope)))
    assert.ok(tools.find(t=>t.name===name).description.includes(pair[1]))
  }
  assert.deepEqual(Object.values(pairs).map(pair=>pair[1]).sort(),supported.filter(scope=>scope.startsWith('rattan:company:')))
  // Issue exactly the discovered pair. Owner and partner calls retain just the primary.
  const tool=(name,args,who)=>s.tool(name,args,{scope:scopes.get('rattan.'+name),...who})
  const partnerList=async()=>new Map((await s.call('tools/list',{},partner.token)).tools.map(t=>[t.name,t._meta['com.runeditrun/scope']]))
  const invite=async(name,args)=>{
    // The sponsor has the pair, but an unanswered kind must not start work.
    const policy=autonomousPolicy()
    policy.rules=[{id:'records',class:'sensitive',do:'autonomous'},{id:'outside',class:'external',do:'autonomous'}]
    await s.adopt(policy)
    assert.equal(code(await call(name,args)),'policy_unset')
    policy.reviewers=['role:owner']
    policy.rules.push({id:'access',class:'access',do:'review'})
    await s.adopt(policy)
    const result=await call(name,args)
    assert.ok(result._meta['com.runeditrun/review'].id)
    assert.equal(result.structuredContent.revision,args.revision+1)
    // Explicitly cover the remaining kinds needed by this programme.
    policy.rules.push({id:'internal',class:'standard',do:'autonomous'},{id:'service',class:'live',do:'autonomous'},
      {id:'agreements',class:'commitment',do:'review'},{id:'finance',class:'money',do:'review'})
    await s.adopt(policy)
    return result
  }
  const {offer,programme,revision,url}=await prepareOffer({tool},{holdDays:0,minimum:0},invite)
  const native=(path,cookie=s.cookie)=>s.request(new Request(origin+path,{headers:{cookie}}))
  const read=async(name,data={})=>{
    const r=await call(name,{data})
    assert.ok(r.structuredContent,name+' '+code(r))
    return r.structuredContent
  }
  return {...s,ops,partner,roster,call,tool,discover,partnerList,native,read,offer,programme,revision,url,
    ownerOnly:()=>s.roster(null),stop:()=>s.roster(null,true)}
}

test('Signed delegation prepares an offer without assent or delivery and respects the company window',async t=>{
  const s=await company(t)
  const {offer,partner,call,read,revision}=s
  const data={inviteId:offer.id}
  assert.equal((await read('partner.read',data)).result.source.deliveryStatus,'prepared')
  const admin={...s.ops.token,scope:'rattan:programme:manage rattan:company:programme.publish'}
  assert.equal(code(await s.tool('programme.publish',write(s.programme,revision),admin)),'forbidden')
  const guide=await s.native('/docs/agents')
  assert.equal(guide.status,200)
  assert.match(await guide.text(),/rattan_company_scopes/)
  for(const route of ['/docs/agents','/app','/app/partners','/app/programme','/app/import','/app/drafts']){
    assert.equal((await s.native(route,s.ops.cookie)).status,403,route)
  }
  assert.equal((await s.send('/agents/api/pause',{paused:true},{cookie:s.ops.cookie})).status,403)
  assert.equal((await s.send('/agents/api/state',undefined,{cookie:s.cookie})).status,200)
  assert.equal(code(await call('partner.invite',write({...offer,id:'self',email:' OPS@EXAMPLE.TEST '},revision))),'self_escalation')
  const assent={data:{...data,termsId:offer.termsId}}
  const recipient={...partner.token,scope:'rattan:partner:read'}
  assert.equal(code(await s.tool('partner.record_acceptance',assent,{...s.ops.token,scope:'rattan:partner:read rattan:company:partner.record_acceptance'})),'forbidden')
  assert.equal(code(await s.tool('partner.record_acceptance',assent,recipient)),'invalid_arguments')
  const version=await offerFormRevision(s,partner.cookie,s.url)
  const path=new URL(s.url)
  assert.equal((await s.request(post(path.pathname+path.search,partner.cookie,{termsId:offer.termsId,revision:version}))).status,303)
  const available=await s.partnerList()
  assert.equal(available.get('rattan.partner.record_acceptance'),'rattan:partner:read')
  assert.equal(available.get('rattan.claim.record_dispute'),'rattan:claim:manage')
  assert.ok(!available.has('rattan.claim.read_crm')&&!available.has('rattan.report.run'))
  const receipt=(await s.tool('partner.record_acceptance',assent,recipient)).structuredContent.result
  const accepted=await read('partner.read',data)
  assert.equal(accepted.result.acceptance.actor,partner.token.email)
  assert.equal(accepted.result.acceptance.evidence,receipt.evidence)
  assert.deepEqual(accepted.result.history,[])
  assert.match(await (await s.native('/app/partners')).text(),/Stella Media · Accepted/)
  assert.equal((await s.native('/app',partner.cookie)).status,200)
  const terms=await read('programme.read',{id:offer.termsId})
  assert.equal(terms.result.rateBps,2000)
  const membership=await read('partner.read',{partnerId:offer.partnerId})
  assert.deepEqual(membership.result.partner.contacts,[{email:offer.email,role:'sales'}])
  assert.equal((await read('workspace.read')).result.partners[0].id,offer.partnerId)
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
  const draft=await save('claim.draft',intro)
  assert.deepEqual([draft.status,draft.preparedBy],['draft',s.ops.token.email])
  const record=await save('claim.record',{...intro,evidence:'source/intro'})
  assert.deepEqual([record.actor,record.recordedBy],[email,s.ops.token.email])
  assert.equal(code(await s.call(link,write({claimId},revision))),'invalid_arguments')
  const event=await save('claim.record',{id:'q',claimId,status:'qualified',occurredAt:'2026-02-03T12:00:00Z',evidence:'source/q'})
  assert.deepEqual([event.status,event.recordedBy],['qualified',s.ops.token.email])
  return {...s,save,revision}
}

const proof=ref=>({claimId,externalRef:ref,readBackRef:ref,deliveryEvidence:'delivery/'+ref,
  readBackEvidence:'fetch/'+ref,readBackAt:now()})
const withdrawal={claimId,expectedRef:'opp/999',action:'withdraw',reason:'Wrong account'}

test('A delegated CRM correction survives restart with the dispute, commission and settlement intact',async t=>{
  const {read,save,call,tool,partnerList,partner,offer,reopen,revision,ops,native,send,adopt,cookie,ownerOnly,stop}=await qualified(t)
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
  const forbiddenDispute=write({...own,claimId,evidence:'company'},(await read('workspace.revision')).revision)
  assert.equal(code(await tool('claim.record_dispute',forbiddenDispute,{...ops.token,
    scope:'rattan:claim:manage rattan:company:claim.record_dispute'})),'forbidden')
  assert.equal(code(await tool('claim.explain',{data:{saleId,partnerId:'other'}},partner.token)),'forbidden')
  const scoped=await tool('claim.explain',{data:own},partner.token)
  const dispute=write({...own,claimId,evidence:'partner/review'},scoped.structuredContent.revision)
  const disputeScope=(await partnerList()).get('rattan.claim.record_dispute')
  assert.equal(disputeScope,'rattan:claim:manage')
  const receipt=(await tool('claim.record_dispute',dispute,{...partner.token,scope:disputeScope})).structuredContent.result
  assert.equal(receipt.actor,partner.token.email)
  assert.doesNotMatch(JSON.stringify(scoped),/competing|private\/2|opp\/999/)
  const ruling=await read('claim.explain',{saleId})
  assert.deepEqual(ruling.result.disputes,[receipt])
  assert.equal((await save('claim.resolve',{saleId,claimId,evidenceId:claimId},ruling.revision)).claimId,claimId)
  assert.equal((await read('commission.preview',{saleId})).result.lines[0].cents,2000)
  await save('commission.reconcile',{})
  const prepared=await save('payout.prepare',{partnerId:offer.partnerId,id:'batch',mode:'live',cutoff:now()})
  assert.deepEqual([prepared.settledCents,prepared.outstandingCents,prepared.receipts],[0,2000,[]])
  const settled=await save('payout.record_receipts',{id:'receipt',batchId:'batch',status:'settled',cents:2000,
    evidence:'journal/408',occurredAt:now()})
  assert.equal(settled.receipts[0].recordedBy,ops.token.email)
  assert.equal(settled.availableToSubmitCents,0)
  const evidence=async()=>{
    const {lines,balances,receipts,totals}= (await read('report.run')).result
    return {lines,balances,receipts,totals,credit:(await read('claim.explain',{saleId})).result,
      commission:(await read('commission.explain',{saleId})).result}
  }
  const before=await evidence()
  assert.deepEqual(before.credit.history.map(r=>r.claimId),['competing',claimId])
  assert.deepEqual([before.balances.settledCents,before.balances.pendingCents,before.totals.qualifiedCount],[2000,0,1])
  // The company elects after-the-fact review. No permission for payments or new commitments.
  const elected=autonomousPolicy()
  elected.reviewers=['role:owner']
  elected.rules.push({id:'inspect',class:'external',do:'review'},
    {id:'no-pay',class:'money',do:'blocked'},{id:'no-contract',class:'commitment',do:'blocked'})
  await adopt(elected)
  const linked=await read(lookup,crm.data)
  const undo=write(withdrawal,linked.revision)
  const withdrawalResult=await call(link,undo)
  const marker=withdrawalResult.structuredContent.result
  assert.equal(withdrawalResult._meta['com.runeditrun/decision'].disposition,'review')
  assert.ok(withdrawalResult._meta['com.runeditrun/review'].id)
  const pending=await read(lookup,crm.data)
  assert.equal(pending.result.current,null)
  const fix=write({...withdrawal,action:'correct',reason:'Host matched account 841 and Annual',...proof('opp/841')},pending.revision)
  assert.equal(code(await call(link,write({...fix.data,readBackAt:marker.recordedAt},pending.revision))),'invalid_arguments')
  assert.equal(code(await call(link,write({...fix.data,readBackEvidence:first.readBackEvidence},pending.revision))),'invalid_arguments')
  assert.deepEqual(await read(lookup,crm.data),pending)
  await call(link,fix) // Lost acknowledgement
  await reopen()
  const fresh=await read(lookup,crm.data)
  assert.equal(fresh.result.current.externalRef,'opp/841')
  assert.equal(fresh.revision,pending.revision+1)
  const replay=await call(link,fix)
  const current=replay.structuredContent.result
  const reviewId=replay._meta['com.runeditrun/review'].id
  const reviews=async cookie=>(await (await send('/agents/api/reviews',undefined,{cookie})).json()).reviews
  const owner=await reviews(cookie)
  assert.equal(owner.filter(r=>r.tool==='rattan.claim.link_crm').length,2)
  const summary=(tool,id)=>owner.find(r=>r.tool==='rattan.'+tool&&r.summary.target.id===id).summary
  assert.match(summary('partner.invite',offer.id).items[0],/without sending/)
  assert.match(summary('partner.set_membership',offer.partnerId).items[0],/existing agreement/)
  assert.match(summary('claim.record',claimId).items[0],/No new commitment/)
  const paid=summary('payout.record_receipts','batch')
  assert.match(paid.target.name,/, live payout of USD 20\.00$/)
  assert.deepEqual(paid.items.map(item=>item.replace(/[A-Z][a-z]{2} \d+, \d{4}$/,'DAY').replace(/[0-9a-f]{64}$/,'HASH')),
    ['Record external payment evidence. No funds move.','Paid: USD 20.00 on DAY',
      'The whole payout is USD 20.00. Before this, nothing is recorded as paid on it','Earned and payable up to DAY','Record receipt',
      'Policy amount: the whole payout, only to check it against your company’s limits. Your yes does not charge or pay that sum.','Evidence version HASH'])
  const dashboard=await native('/agents')
  assert.equal(dashboard.status,200)
  assert.match(await dashboard.text(),/Record external payment evidence. No funds move./)
  const review=owner.find(r=>r.id===reviewId)
  assert.equal(review.state,'open')
  assert.equal(review.tool,'rattan.claim.link_crm')
  assert.equal(review.summary.target.id,claimId)
  assert.deepEqual(review.summary.items.slice(1),['correct','opp/999','opp/841'])
  const mark=as=>send('/agents/api/reviews/'+reviewId+'/reviewed',{},{cookie:as})
  for(const who of [ops,partner]){
    assert.deepEqual(await reviews(who.cookie),[])
    assert.equal((await mark(who.cookie)).status,403)
  }
  assert.equal((await (await mark(cookie)).json()).review.state,'reviewed')
  assert.equal(current.externalRef,'opp/841')
  assert.deepEqual(current,fresh.result.current)
  assert.equal(current.recordedBy,ops.token.email)
  assert.deepEqual((await call(link,undo)).structuredContent.result,marker)
  assert.equal(code(await call(link,prepare)),'revision_conflict')
  assert.deepEqual((await read(lookup,crm.data)).result,{claimId,status:'linked',current,history:[first,marker,current]})
  assert.deepEqual(await evidence(),before)
  const payouts=await native('/app/payouts')
  assert.equal(payouts.status,200)
  assert.match(await payouts.text(),/journal\/408/)
  for(const who of [ops,partner]){
    assert.equal((await native('/app/payouts',who.cookie)).status,403)
    assert.equal((await native('/app/reports',who.cookie)).status,403)
  }
  for(const server of [process.env.RATTAN_POLICY_INPUT,process.env.RATTAN_POLICY_CANDIDATE]){
    if(process.env.RATTAN_BUILT_WORKER!=='1'||!server)continue
    await reopen(server)
    const metadata=await (await send('/.well-known/oauth-protected-resource/mcp')).json()
    if(server===process.env.RATTAN_POLICY_CANDIDATE)assert.equal(metadata.rattan_company_scopes,undefined)
    else assert.deepEqual(metadata.rattan_company_scopes['rattan.claim.link_crm'],['rattan:claim:manage','rattan:company:claim.link_crm'])
    assert.deepEqual((await read(lookup,crm.data)).result.history,[first,marker,current])
    assert.deepEqual((await call(link,fix)).structuredContent.result,current)
    assert.deepEqual(await evidence(),before)
    await reopen()
    assert.deepEqual((await read(lookup,crm.data)).result.current,current)
    assert.deepEqual(await evidence(),before)
  }
  if(process.env.RATTAN_BUILT_WORKER==='1'&&process.env.RATTAN_POLICY_BASE){
    await reopen(process.env.RATTAN_POLICY_BASE)
    assert.equal(code(await call(lookup,crm)),'forbidden')
    assert.equal(code(await call(link,fix)),'forbidden')
    assert.deepEqual((await tool(lookup,crm)).structuredContent.result,{claimId,status:'linked',current,history:[first,marker,current]})
    assert.deepEqual((await tool('report.run')).structuredContent.result.receipts,before.receipts)
    await reopen()
    assert.deepEqual(await evidence(),before)
  }
  // On the same journal, return to the owner-only issuer shape. The retained
  // native accounts cannot use a signed pair for fresh work or replay.
  await ownerOnly()
  await reopen()
  assert.equal(code(await call(lookup,crm)),'forbidden')
  assert.equal(code(await call(link,fix)),'forbidden')
  const executor={act:{sub:'executor-841',name:'Operations'}}
  assert.deepEqual((await tool(lookup,crm,executor)).structuredContent.result.history,[first,marker,current])
  assert.deepEqual((await tool('report.run',{},executor)).structuredContent.result.receipts,before.receipts)
  await stop()
  await reopen()
  assert.equal(code(await tool(lookup,crm,executor)),401)
  assert.equal(code(await call(link,fix)),401)
  assert.match(await (await native('/app/payouts')).text(),/journal\/408/)
})

test('Company review and approval, restriction, revocation and Stop apply to signed CRM calls and replay', independentWithdrawals(async (t, ending) => {
  const {call,tool,adopt,send,ops,partner,cookie,revision,roster,stop,discover}=await qualified(t)
  const args=write(proof('opp/999'),revision)
  const read=()=>call(lookup,crm)
  const record=()=>call(link,args)
  const legacy={...ops.token,scope:'rattan:claim:read rattan:claim:manage'}
  assert.equal(code(await tool(lookup,crm,legacy)),'forbidden')
  const missing=await tool(link,args,legacy)
  assert.equal(code(missing),'forbidden')
  assert.deepEqual(missing._meta['com.runeditrun/error'].rattan_company_scopes['rattan.claim.link_crm'],
    ['rattan:claim:manage','rattan:company:claim.link_crm'])
  assert.equal(code(await tool(link,args,{...ops.token,scope:'rattan:claim:manage rattan:company:claim.record'})),'forbidden')
  assert.equal(code(await tool(link,args,{...ops.token,scope:'rattan:claim:read rattan:company:claim.link_crm'})),403)
  const metadata=await (await send('/.well-known/oauth-protected-resource/mcp')).json()
  const paired=(name,args,who)=>tool(name,args,{...who,scope:metadata.rattan_company_scopes['rattan.'+name].join(' ')})
  assert.equal(code(await paired(lookup,crm,{...ops.token,consent:''})),401)
  assert.equal(code(await paired(lookup,crm,partner.token)),'forbidden')
  await roster('admin','admin')
  assert.equal(code(await paired(link,args,partner.token)),'forbidden')
  assert.ok(metadata.scopes_supported.includes('rattan:company:claim.read_crm'))
  assert.ok(!metadata.scopes_supported.includes('rattan:company:programme.publish'))

  const policy=autonomousPolicy()
  policy.rules=[{id:'read',class:'sensitive',do:'review'}]
  policy.reviewers=['role:owner']
  await adopt(policy)
  const partial=(await discover()).tools.map(tool=>tool.name)
  assert.ok(partial.includes('rattan.claim.read_crm'))
  assert.ok(!partial.includes('rattan.claim.link_crm'))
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
  const approvalPath='/agents/api/approvals/'+held._meta['com.runeditrun/approval'].id
  assert.equal((await send(approvalPath,undefined,{cookie:partner.cookie})).status,403)
  assert.equal((await send(approvalPath+'/approve',{summary_sha256:'wrong'},{cookie})).status,409)
  assert.equal((await approve(held,ops.cookie)).status,403)
  assert.equal((await read()).structuredContent.revision,revision)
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
  await adopt(autonomousPolicy())
  const pause=paused=>send('/agents/api/pause',{paused},{cookie})
  assert.equal((await pause(true)).status,200)
  assert.equal(code(await read()),'agents_paused')
  assert.equal((await pause(false)).status,200)
  await adopt(autonomousPolicy(),{paused:true})
  assert.equal(code(await record()),'agents_paused')
  await adopt(autonomousPolicy())
  await roster('member')
  for(const action of [read,record])assert.equal(code(await action()),'forbidden')
  await roster()
  if(ending!=='stop'){
    await adopt(autonomousPolicy(),{revoked:revocation(ending,ops.token)})
    for(const action of [read,record])assert.equal(code(await action()),401)
    return
  }
  await adopt(autonomousPolicy())
  assert.ok((await read()).structuredContent)
  assert.ok((await tool(lookup,crm)).structuredContent)
  await stop()
  for(const action of [read,record])assert.equal(code(await action()),401)
  assert.equal(code(await tool(lookup,crm)),401)
}))
