// One working week and a month end at Fernhill Software, an invented company
// that sells Fernhill Rota to clinics and has twelve referral partners by Friday.
// Every company call goes through the signed door as the owner's agent. The steps that
// belong to the owner or to a partner are marked. Set RATTAN_WEEK_TRACE to a file
// path to keep every call and answer as one JSON object per line.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {autonomousPolicy} from './agent-signing.mjs'
import {datedStore,setClock} from './clock.mjs'
import {origin,post} from './close.mjs'
import {installation} from './installation.mjs'

const trace=process.env.RATTAN_WEEK_TRACE
if(trace)writeFileSync(trace,'')
const offering='Fernhill Rota annual'
const shared={programme:'Fernhill partners',offering,effectiveAt:'2031-09-01',holdDays:14,renewalDays:0,bounty:0,minimum:5000,
  precedence:'introduction',bountyRefund:'prorate',eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',
  adjustmentRule:'carry-forward',disclosure:'We may earn a commission if you buy.',
  promotion:'Use the published product facts. No voucher sites. A partner earns nothing on a business it owns.'}
const agency={...shared,id:'agency-2031',track:'agency',windowDays:90,rateBps:2000}
const affiliate={...shared,id:'affiliate-2031',track:'affiliate',windowDays:30,rateBps:1500}

// Partners with an agreement signed on 1 September. Agencies introduce people. Affiliates have a checkout code.
const agencies={northgate:['Northgate Practice Advisers','northgate.example'],marlow:['Marlow & Reed Consulting','marlowreed.example'],
  kestrel:['Kestrel IT Services','kestrel-it.example'],pike:['Pike Bookkeeping','pikebooks.example'],
  harrow:['Harrow Systems','harrowsys.example'],osprey:['Osprey Locums','ospreylocums.example']}
const affiliates={isla:['Rota Notes','rotanotes.example','ISLA10'],lumen:['Lumen Reviews','lumenreviews.example','LUMEN10'],
  tansy:['The Clinic Desk','clinicdesk.example','DESK10']}

async function fernhill(t) {
  // The owner signs in on Monday for the week. The history before it is then recorded on its own dates.
  setClock(t,'2031-10-27T08:00:00Z')
  const dir=mkdtempSync(join(tmpdir(),'rattan-week-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const s=await installation(t,join(dir,'store'),process.env.RATTAN_BUILT_WORKER==='1'?datedStore:undefined)
  await s.adopt(autonomousPolicy())
  let revision=0,key=0
  const reads=/^(workspace|report|portal\.read|partner\.read|claim\.explain|commission\.(explain|preview))/
  async function attempt(name,data={}) {
    const answer=await s.tool(name,reads.test(name)?{data}:{data,revision,idempotency_key:'week-'+(++key)})
    if(trace)appendFileSync(trace,JSON.stringify({at:new Date().toISOString(),call:'rattan.'+name,data,answer:answer.structuredContent??answer})+'\n')
    if(answer.isError)return {refused:answer._meta['com.runeditrun/error']}
    if(typeof answer.structuredContent.revision==='number')revision=answer.structuredContent.revision
    return answer.structuredContent
  }
  async function call(name,data) {
    const answer=await attempt(name,data)
    assert.equal(answer.refused,undefined,name+' '+JSON.stringify(answer.refused))
    return answer.result
  }
  // A new day renews the company's signed policy and reads the current revision.
  async function day(instant) {
    setClock(t,instant)
    await s.roster(null)
    await s.adopt(autonomousPolicy())
    await call('workspace.revision')
  }
  const page=(address,cookie)=>s.request(new Request(new URL(address,origin),{headers:{cookie}}))
  // OWNER, then PARTNER. The owner gives sign-in access and the named person accepts the terms in their own session.
  async function accept(inviteId,termsId) {
    const form=post('/app/partners/access',s.cookie,{inviteId})
    form.headers.set('cf-connecting-ip','192.0.2.1')
    const token=(await (await s.request(form)).text()).match(/\/auth\/confirm\?token=([\w-]+)/)[1]
    const joined=await s.account('confirm',{token}), cookie=joined.headers.get('set-cookie').split(';')[0]
    const {pathname,search}=new URL(joined.headers.get('location'),origin)
    const offer=(await (await page(pathname+search,cookie)).text()).match(/name="revision" value="([^"]+)"/)[1]
    assert.equal((await s.request(post(pathname+search,cookie,{termsId,revision:offer}))).status,303)
    await call('workspace.revision')
  }
  const fact=(id,saleId,kind,customer,day,usd)=>call('source.reconcile',{facts:[{id,saleId,kind,customer,offering,
    occurredAt:day+'T12:00:00Z',mode:'live',cents:usd*100,evidence:'billing/'+id}]})
  return {
    call,attempt,day,accept,
    introduce:(id,partnerId,customer,day)=>call('claim.record',{id,partnerId,customer,offering,kind:'introduction',
      actor:partnerId==='brightward'?'nell@brightward.example':'referrals@'+agencies[partnerId][1],occurredAt:day+'T09:00:00Z',evidence:'crm/'+id}),
    sale:(id,customer,day,usd)=>fact(id,id,'sale',customer,day,usd),
    refund:(id,saleId,customer,day,usd)=>fact(id,saleId,'refund',customer,day,usd),
    async checkout(saleId,code,day) {
      await call('tracking.observe',{kind:'checkout',id:'checkout-'+saleId,saleId,code,occurredAt:day+'T11:58:00Z',evidence:'shop/'+saleId})
      return (await call('tracking.inspect',{saleId})).claimId
    },
    async reward(...saleIds) {
      const decided=[]
      for(const saleId of saleIds)decided.push(await call('claim.resolve',{saleId}))
      const {issues}=await call('commission.reconcile')
      assert.deepEqual(issues,[])
      return decided
    },
  }
}

async function enrol({call,day}) {
  await day('2031-09-01T08:00:00Z')
  await call('programme.publish',agency)
  await call('programme.publish',affiliate)
  for(const [termsId,group] of [[agency.id,agencies],[affiliate.id,affiliates]])for(const [id,[name,domain]] of Object.entries(group)) {
    await call('partner.set_membership',{id,name,termsId,acceptedAt:'2031-09-01T08:00:00Z',evidence:'agreements/'+id,contacts:[
      {email:'accounts@'+domain,role:'finance'},...termsId===agency.id?[{email:'referrals@'+domain,role:'sales'}]:[]]})
  }
  await day('2031-09-01T09:00:00Z')
  for(const [partnerId,[,,code]] of Object.entries(affiliates)) {
    const url='https://fernhill.example/rota?partner='+partnerId
    await call('tracking.observe',{kind:'destination',url,evidence:'site/rota'})
    const {id}=await call('tracking.issue',{partnerId,url,expiresAt:'2032-09-01T00:00:00Z',requestId:'link-'+partnerId})
    await call('tracking.observe',{kind:'code',code,evidence:'shop/'+code})
    await call('tracking.map_code',{id,code})
  }
}

test('An agent runs a partner programme through a working week and a month end',async t=>{
  const f=await fernhill(t), {call,attempt,day}=f
  await enrol(f)

  // September. Five sales, one partial refund, and four statements the owner paid on 5 October.
  await day('2031-09-26T09:00:00Z')
  await f.introduce('I-101','northgate','elm-street-dental','2031-09-02')
  await f.introduce('I-102','pike','harbour-vets','2031-09-03')
  await f.introduce('I-103','marlow','orchard-physio','2031-09-05')
  await f.introduce('I-104','pike','willow-clinic','2031-09-10')
  await f.sale('S-1001','elm-street-dental','2031-09-09',2400)
  await f.sale('S-1005','bay-optical','2031-09-11',1200)
  await f.checkout('S-1005','ISLA10','2031-09-11')
  await f.sale('S-1002','harbour-vets','2031-09-12',2400)
  await f.sale('S-1003','orchard-physio','2031-09-14',6000)
  await f.refund('R-1','S-1002','harbour-vets','2031-09-22',600)
  await f.sale('S-1004','willow-clinic','2031-09-25',1200)
  await f.reward('S-1001','S-1002','S-1003','S-1004','S-1005')
  await day('2031-09-30T17:00:00Z')
  const september={northgate:48000,pike:36000,marlow:120000,isla:18000}
  for(const [partnerId,cents] of Object.entries(september)) {
    const batch=await call('payout.prepare',{id:'september-'+partnerId,partnerId,mode:'live',cutoff:'2031-09-30T17:00:00Z'})
    assert.equal(batch.availableToSubmitCents,cents,partnerId)
  }
  // OWNER. The payments themselves. The agent records what the bank shows.
  await day('2031-10-05T15:00:00Z')
  for(const [partnerId,cents] of Object.entries(september))await call('payout.record_receipts',{id:'bank-'+partnerId,
    batchId:'september-'+partnerId,status:'settled',cents,evidence:'bank/2031-10-05/'+partnerId,occurredAt:'2031-10-05T09:00:00Z'})

  // October before the week. Northgate brings most of it.
  await day('2031-10-20T09:00:00Z')
  for(const claim of [['I-105','northgate','riverside-dental','2031-09-18'],['I-106','northgate','summit-physio','2031-09-24'],
    ['I-107','northgate','linden-vets','2031-09-29'],['I-108','northgate','quarry-road-surgery','2031-10-02'],
    ['I-109','marlow','beacon-chiropractic','2031-10-01'],['I-110','marlow','cedar-paediatrics','2031-10-06'],
    ['I-111','osprey','mill-lane-surgery','2031-10-07'],['I-112','osprey','fairview-dental','2031-10-09'],
    ['I-113','northgate','ashdown-clinics','2031-10-15']])await f.introduce(...claim)
  for(const sale of [['S-1006','riverside-dental','2031-10-03',6000],['S-1007','summit-physio','2031-10-07',6000],
    ['S-1008','linden-vets','2031-10-10',2400],['S-1009','quarry-road-surgery','2031-10-13',2400],
    ['S-1010','glebe-podiatry','2031-10-14',1200],['S-1011','north-pier-optical','2031-10-08',1200],
    ['S-1012','beacon-chiropractic','2031-10-11',2400]])await f.sale(...sale)
  await f.checkout('S-1010','ISLA10','2031-10-14')
  await f.checkout('S-1011','DESK10','2031-10-08')
  await f.reward('S-1006','S-1007','S-1008','S-1009','S-1010','S-1011','S-1012')

  // Monday 27 October. Four applications. Two fit, one is a voucher site and one has not said who owns it.
  await day('2031-10-27T09:00:00Z')
  const applicant=(applicationId,partnerId,name,email,role,termsId)=>({applicationId,partnerId,name,email,role,termsId})
  const judge=(who,outcome,extra)=>call('partner.set_membership',{...who,formId:'partner-form',outcome,evidence:'inbox/'+who.applicationId,...extra})
  const invite=async who=>{
    await call('partner.invite',{...who,id:'offer-'+who.partnerId,expiresAt:'2031-11-10T00:00:00Z'})
    await f.accept('offer-'+who.partnerId,who.termsId)
    assert.equal((await call('partner.read',{inviteId:'offer-'+who.partnerId})).acceptance.actor,who.email)
  }
  const nell=applicant('APP-21','brightward','Bright Ward Consulting','nell@brightward.example','sales',agency.id)
  const juno=applicant('APP-23','juno','Practice Manager Weekly','juno@pmweekly.example','finance',affiliate.id)
  const hal=applicant('APP-24','dellfenn','Dell & Fenn','hal@dellfenn.example','sales',agency.id)
  await judge(nell,'approved',{identityEvidence:'checks/brightward'})
  await judge(applicant('APP-22','couponcave','Coupon Cave','deals@couponcave.example','finance',affiliate.id),'declined')
  await judge(juno,'approved',{identityEvidence:'checks/pmweekly'})
  await judge(hal,'pending')
  await invite(nell)
  await invite(juno)
  // Marlow asked for October early. The owner approves USD 480 in finance and has not sent it.
  const early=await call('payout.prepare',{id:'october-early-marlow',partnerId:'marlow',mode:'live',cutoff:'2031-10-27T09:00:00Z'})
  assert.equal(early.availableToSubmitCents,48000)

  // Tuesday 28 October. Kestrel introduced a clinic that its own director owns, and it has paid.
  await day('2031-10-28T15:00:00Z')
  await f.sale('S-1013','ashdown-clinics','2031-10-27',6000)
  await f.reward('S-1013')
  await f.introduce('I-114','kestrel','talon-diagnostics','2031-10-24')
  await f.sale('S-1014','talon-diagnostics','2031-10-28',2400)
  await f.reward('S-1014')
  const refusal={id:'E-114',claimId:'I-114',status:'declined',exclusion:'self_referral',occurredAt:'2031-10-28T14:30:00Z',evidence:'registry/talon-directors'}
  assert.match((await attempt('claim.record',{...refusal,since:'2031-10-28T00:00:00Z'})).refused.reason,/since must be at or before the claim/)
  await call('claim.record',{...refusal,since:'2029-04-01T00:00:00Z'})
  // The reward was already posted, so the books say what is left to do.
  assert.match((await call('commission.preview',{saleId:'S-1014'})).issues[0].reason,/excluded\. Run claim\.resolve/)
  const [own]=await f.reward('S-1014')
  assert.equal(own.claimId,null)
  const {candidates,history}=await call('claim.explain',{saleId:'S-1014'})
  assert.match(candidates[0].reason,/self-referral/)
  assert.deepEqual(history.map(entry=>entry.claimId),['I-114',null])

  // The same day Marlow and Lumen both claim Cedar Paediatrics. The introduction ranks first under the terms.
  await f.sale('S-1015','cedar-paediatrics','2031-10-28',2400)
  const code=await f.checkout('S-1015','LUMEN10','2031-10-28')
  const [cedar]=await f.reward('S-1015')
  assert.equal(cedar.claimId,'I-110')
  assert.deepEqual(cedar.considered,['I-110',code])
  assert.match((await call('claim.explain',{saleId:'S-1015'})).candidates[1].reason,/introduction ranks ahead/)

  // Wednesday 29 October. Beacon is refunded in full after Marlow's reward on it was approved.
  await day('2031-10-29T15:00:00Z')
  await f.refund('R-2','S-1012','beacon-chiropractic','2031-10-29',2400)
  await f.reward()
  const stopped=await call('payout.export',{id:'october-early-marlow'})
  assert.equal(stopped.stale,true)
  assert.equal(stopped.availableToSubmitCents,0)
  // OWNER. Finance cancels the unsent payment. The agent records that it will never settle.
  await call('payout.record_receipts',{id:'bank-marlow-cancelled',batchId:'october-early-marlow',status:'failed',cents:0,
    evidence:'finance/cancelled-before-sending',occurredAt:'2031-10-29T14:00:00Z'})

  // Thursday 30 October. Pike expected 20% of USD 3,600 and received USD 360.
  await day('2031-10-30T10:00:00Z')
  const {finance}=await call('portal.read_partner_view',{partnerId:'pike',role:'finance'})
  const paid=finance.statements[0].items.map(item=>item.id), entries=[]
  for(const {id,maturesAt} of finance.items) {
    const {line}=await call('commission.explain',{lineId:id})
    entries.push([line.saleId,line.reason,line.cents,paid.includes(id)?'paid':maturesAt.slice(0,10)])
  }
  assert.deepEqual(entries,[['S-1002','Collected revenue',48000,'paid'],['S-1002','Succeeded refund',-12000,'paid'],
    ['S-1004','Collected revenue',24000,'2031-10-09']])
  await judge(hal,'approved',{evidence:'inbox/APP-24-reply',identityEvidence:'registry/dellfenn'})
  await invite(hal)

  // Friday 31 October. A new partner's first sale, a sale nobody referred, then the month end.
  await day('2031-10-31T17:00:00Z')
  await f.introduce('I-115','brightward','juniper-house-clinic','2031-10-30')
  await f.sale('S-1016','walk-in-osteopaths','2031-10-30',1200)
  await f.sale('S-1017','juniper-house-clinic','2031-10-31',1200)
  const [walkIn,first]=await f.reward('S-1016','S-1017')
  assert.deepEqual([walkIn.claimId,first.claimId],[null,'I-115'])
  const {partners}=await call('workspace.read')
  assert.equal(partners.length,12)
  const statements={}
  for(const {id} of partners) {
    const batch=await call('payout.prepare',{id:'october-'+id,partnerId:id,mode:'live',cutoff:'2031-10-31T17:00:00Z'})
    if(batch.availableToSubmitCents)statements[id]=batch.availableToSubmitCents
  }
  assert.deepEqual(statements,{northgate:336000,pike:24000,isla:18000,tansy:18000})

  // What the owner hears on Friday.
  const report=await call('report.run',{mode:'live',start:'2031-10-01',end:'2031-10-31'})
  const {totals,balances}=report
  assert.deepEqual([totals.saleCount,totals.collectedCents,totals.netBasisCents,totals.netCommissionCents],[10,3120000,2880000,564000])
  assert.deepEqual([balances.maturedOutstandingCents,balances.heldCents,balances.settledCents],[396000,192000,222000])
  const brought=Object.fromEntries(report.byPartner.filter(row=>row.netBasisCents).map(row=>[row.partnerId,[row.netBasisCents,row.netCommissionCents]]))
  assert.deepEqual(brought,{northgate:[2280000,456000],marlow:[240000,48000],isla:[120000,18000],tansy:[120000,18000],brightward:[120000,24000]})
  const quiet=(await call('report.pipeline',{start:'2031-10-01',end:'2031-10-31'})).introductions
    .filter(row=>row.partnerId==='osprey').map(row=>row.status)
  assert.deepEqual(quiet,['no_recorded_follow_through','no_recorded_follow_through'])
  t.diagnostic('October brought USD 28,800 after refunds and cost USD 5,640. Northgate brought USD 22,800 of it. USD 3,960 is ready for the owner to pay.')
})

test('A mistaken exclusion is withdrawn and the credit returns, and an existing opportunity excludes a later claim',async t=>{
  const f=await fernhill(t), {call,attempt,day}=f
  await enrol(f)
  await day('2031-09-20T09:00:00Z')
  await f.introduce('I-1','kestrel','talon-diagnostics','2031-09-10')
  await f.sale('S-1','talon-diagnostics','2031-09-15',2400)
  const finding={claimId:'I-1',status:'declined',occurredAt:'2031-09-20T08:00:00Z',since:'2031-09-01T00:00:00Z'}
  await call('claim.record',{...finding,id:'E-1',exclusion:'self_referral',evidence:'registry/wrong-talon'})
  assert.equal((await f.reward('S-1'))[0].claimId,null)

  const undo={id:'E-2',claimId:'I-1',status:'acknowledged',occurredAt:'2031-09-20T08:30:00Z',evidence:'registry/right-talon'}
  assert.match((await attempt('claim.record',{...undo,reinstates:'E-9'})).refused.reason,/current exclusion/)
  await call('claim.record',{...undo,reinstates:'E-1'})
  assert.equal((await f.reward('S-1'))[0].claimId,'I-1')
  const {lines}=await call('commission.explain',{saleId:'S-1'})
  assert.equal(lines.reduce((sum,line)=>sum+line.cents,0),48000)

  await call('claim.record',{...finding,id:'E-3',exclusion:'existing_opportunity',evidence:'crm/opportunity-7'})
  assert.equal((await f.reward('S-1'))[0].claimId,null)
  assert.match((await call('claim.explain',{saleId:'S-1'})).candidates[0].reason,/CRM opportunity already existed/)
  const after=await call('commission.explain',{saleId:'S-1'})
  assert.equal(after.lines.reduce((sum,line)=>sum+line.cents,0),0)
})
