import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {contradictions,contradict,checkReport} from './withheld.mjs'
import {member} from './recipient.mjs'
import {installation} from './installation.mjs'
import {autonomousPolicy} from './agent-signing.mjs'

// PARTNER-005–010 through the signed MCP door with live-mode evidence: a named
// introduction and an overlapping affiliate code, one $100 sale at 20%, a $25 refund,
// one batch and the partner's own statement. No payment leaves Rattan.
const error=result=>result._meta?.['com.runeditrun/error']
function agent(tool,revision=0){
  const call=async(name,data)=>{
    const response=await tool(name,{data,revision,idempotency_key:crypto.randomUUID()})
    if(!error(response))revision=response.structuredContent.revision
    return response
  }
  const write=async(name,data)=>{
    const response=await call(name,data)
    assert.equal(error(response),undefined,name)
    return response.structuredContent.result
  }
  const read=async(name,data={})=>{
    const response=await tool(name,{data})
    assert.equal(error(response),undefined,name)
    return response.structuredContent.result
  }
  return {call,write,read}
}
const iso=ms=>new Date(ms).toISOString()
const terms={programme:'partners',offering:'studio-annual',effectiveAt:'2026-01-01',windowDays:90,holdDays:0,
  renewalDays:0,rateBps:2000,bounty:0,minimum:0,precedence:'introduction',bountyRefund:'full',
  eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
  promotion:'Use the published product facts.',disclosure:'I may earn a commission.'}

async function programme(t,filename){
  const worker=filename && process.env.RATTAN_BUILT_WORKER==='1'
    ? (await import('./worker.mjs')).workerStore : undefined
  const state=await installation(t,filename,worker)
  const {adopt,tool}=state
  await adopt(autonomousPolicy())
  const a=agent(tool)
  await a.write('programme.publish',{...terms,id:'agency-v3',track:'agency'})
  await a.write('programme.publish',{...terms,id:'affiliate-v3',track:'affiliate'})
  await a.write('partner.set_membership',{id:'sage',name:'Sage & Finch',termsId:'agency-v3',acceptedAt:'2026-02-01T00:00:00Z',
    evidence:'agreement/sage',ownerEmail:'lead@sage.test',contacts:[{email:'rep@sage.test',role:'sales'},{email:'sage@example.test',role:'finance'}]})
  await a.write('partner.set_membership',{id:'stella',name:'Stella Media',termsId:'affiliate-v3',acceptedAt:'2026-02-01T00:00:00Z',
    evidence:'agreement/stella',ownerEmail:'lead@stella.test',contacts:[{email:'rep@stella.test',role:'sales'},{email:'stella@example.test',role:'finance'}]})
  await a.write('portal.publish_material',{kind:'settings',version:'v1',brandName:'Studio partners',disputeEmail:'partners@studio.test',statementSharing:'detail'})
  await a.write('tracking.observe',{kind:'destination',url:'https://studio.example.test/pricing',evidence:'site/pricing'})
  const link=await a.write('tracking.issue',{partnerId:'stella',url:'https://studio.example.test/pricing',expiresAt:'2030-01-01T00:00:00Z',requestId:'stella-link'})
  await a.write('tracking.observe',{kind:'code',code:'STELLA-10',evidence:'stripe/promo_stella'})
  await a.write('tracking.map_code',{id:link.id,code:'STELLA-10'})
  // Collections follow link issuance in real time; evidence cannot be dated in the future.
  await new Promise(resolve=>setTimeout(resolve,1100))
  const at=Date.now()-600
  const sale={id:'payment-408',saleId:'payment-408',customer:'account-841',offering:'studio-annual',
    occurredAt:iso(at),kind:'sale',cents:10000,evidence:'stripe/pi_408',mode:'live'}
  const refund={...sale,id:'refund-034',kind:'refund',occurredAt:iso(at+100),cents:2500,evidence:'stripe/re_034'}
  const step={
    intro:()=>a.write('claim.record',{id:'CRM-672',partnerId:'sage',customer:'account-841',offering:'studio-annual',kind:'introduction',
      occurredAt:iso(at-2*86400000).replace(/\.\d+Z/,'Z'),actor:'rep@sage.test',evidence:'crm/intro-672'}),
    sale:()=>a.write('source.reconcile',{facts:[sale]}),
    refund:()=>a.write('source.reconcile',{facts:[refund]}),
    code:async()=>{
      await a.write('tracking.observe',{kind:'checkout',id:'cs_408',saleId:'payment-408',occurredAt:iso(at-10),code:'STELLA-10',evidence:'stripe/cs_408'})
      return a.write('tracking.inspect',{saleId:'payment-408'})
    },
    resolve:()=>a.write('claim.resolve',{saleId:'payment-408'}),
    commission:()=>a.write('commission.reconcile',{}),
    prepare:id=>a.call('payout.prepare',{id,partnerId:'sage',mode:'live',cutoff:iso(Date.now())}),
    statement:()=>a.read('portal.read_partner_view',{partnerId:'sage',role:'finance'}),
  }
  return {...a,step,state,link,at,refund}
}
const net=lines=>lines.filter(l=>l.partnerId==='sage').reduce((sum,l)=>sum+l.cents,0)
const privateToSage=['stella','Stella','STELLA-10','cs_408','promo_stella']

test('An agent settles an introduction against an affiliate code, earns $20, posts -$5 and shows one statement',async t=>{
  const p=await programme(t),{step}=p
  await step.intro()
  await step.sale()
  const code=await step.code()
  assert.equal(code.status,'attributed')
  assert.equal((await step.resolve()).claimId,'CRM-672')

  const ruling=await p.read('claim.explain',{saleId:'payment-408'})
  assert.equal(ruling.history.at(-1).occurredAt.length>0,true)
  const [intro,affiliate]=ruling.candidates
  assert.deepEqual([intro.claim.id,intro.claim.termsId,intro.claim.evidence,intro.outcome],['CRM-672','agency-v3','crm/intro-672','credited'])
  assert.deepEqual([affiliate.claim.id,affiliate.claim.termsId,affiliate.claim.evidence,affiliate.outcome],
    [code.claimId,'affiliate-v3','stripe/cs_408','not_credited'])
  assert.match(affiliate.reason,/named introduction ranks ahead.*CRM-672/)
  assert.ok(intro.claim.occurredAt<affiliate.claim.occurredAt)

  const [earned]=(await step.commission()).lines
  assert.deepEqual([earned.partnerId,earned.basis,earned.cents],['sage',10000,2000])
  await step.refund()
  const [adjustment]=(await step.commission()).lines
  assert.deepEqual([adjustment.factId,adjustment.saleId,adjustment.claimId,adjustment.cents],['refund-034','payment-408','CRM-672',-500])

  // The same evidence again changes nothing.
  for(const repeat of [step.intro,step.sale,step.refund,step.code,step.resolve])await repeat()
  assert.deepEqual((await step.commission()).lines,[])

  const batch=await step.prepare('close-1')
  assert.deepEqual([batch.structuredContent.result.cents,batch.structuredContent.result.availableToSubmitCents],[1500,1500])
  const second=await step.prepare('close-2')
  assert.equal(error(second).code,'invalid_arguments')
  assert.match(error(second).reason,/close-1 already reserves this balance/)
  assert.deepEqual((await p.read('workspace.read')).batches,['close-1'])

  const view=await step.statement()
  assert.deepEqual(view.finance.balance,{commissionCents:2000,adjustmentCents:-500,settledCents:0,outstandingCents:1500,unstatedItemIds:[]})
  const [sold,refunded]=view.finance.statements[0].items
  assert.deepEqual([sold.saleId,sold.basis,sold.reason,sold.adjusts],['payment-408',10000,'sale',null])
  assert.deepEqual([refunded.basis,refunded.cents,refunded.reason,refunded.adjusts],[-2500,-500,'refund',sold.id])
  const exported=(await p.call('payout.export',{id:'close-1'})).structuredContent.result
  for(const text of privateToSage){
    assert.equal(JSON.stringify(view).includes(text),false,text)
    assert.equal(JSON.stringify(exported).includes(text),false,text)
  }
})

test('Reversed-order evidence converges and a refund after settlement stays a separate adjustment',async t=>{
  // Refund before sale, code before the introduction: the same entitlement and balance.
  const reversed=await programme(t)
  await reversed.step.refund()
  await reversed.step.sale()
  await reversed.step.code()
  await reversed.step.intro()
  assert.equal((await reversed.step.resolve()).claimId,'CRM-672')
  const lines=(await reversed.step.commission()).lines
  assert.deepEqual([net(lines),lines.filter(l=>l.partnerId!=='sage').length],[1500,0])

  // Previously settled: the $20 receipt stays and the -$5 is carried forward on its own.
  const settled=await programme(t),{step}=settled
  await step.intro();await step.sale();await step.code();await step.resolve();await step.commission()
  assert.equal((await step.prepare('close-1')).structuredContent.result.cents,2000)
  await new Promise(resolve=>setTimeout(resolve,5))
  await settled.write('payout.record_receipts',{id:'journal-1',batchId:'close-1',status:'settled',cents:2000,evidence:'finance/journal-1',occurredAt:iso(Date.now())})
  await step.refund()
  const [adjustment]=(await step.commission()).lines
  assert.equal(adjustment.cents,-500)
  const original=(await settled.call('payout.export',{id:'close-1'})).structuredContent.result
  assert.deepEqual([original.status,original.settledCents,original.lineIds],['settled',2000,['commission:1']])
  const next=(await step.prepare('close-2')).structuredContent.result
  // A later close carries no commission and offers nothing; the -$5 stays withheld.
  assert.deepEqual([next.lineIds,next.cents,next.availableToSubmitCents,next.withheld.map(l=>l.lineId)],[[],0,0,[adjustment.id]])
  const view=await step.statement()
  assert.deepEqual(view.finance.balance,{commissionCents:2000,adjustmentCents:-500,settledCents:2000,outstandingCents:-500,unstatedItemIds:[adjustment.id]})
  assert.equal(view.finance.items.find(item=>item.id===adjustment.id).adjusts,'commission:1')
  assert.deepEqual(view.finance.statements[0].receipts.map(r=>[r.status,r.cents]),[['settled',2000]])
})


test('A consented click and a qualified introduction reach only their own finance reports',async t=>{
  const {step,state,link,at,write,read,call}=await programme(t)
  const click={kind:'click',id:'visit',linkId:link.id,consent:true,mode:'live',occurredAt:iso(at-20),evidence:'site/visit'}
  assert.equal(error(await call('tracking.observe',{...click,consent:false})).code,'invalid_arguments')
  await step.intro()
  await write('claim.record',{id:'private-event',claimId:'CRM-672',status:'qualified',occurredAt:iso(at-5),evidence:'crm/qualification'})
  await step.sale()
  await write('tracking.observe',{kind:'checkout',id:'cs_408',saleId:'payment-408',occurredAt:iso(at-10),
    linkId:link.id,linkSource:'click',clickedAt:click.occurredAt,consent:true,evidence:'stripe/cs_408'})
  await write('tracking.inspect',{saleId:'payment-408'})
  await step.resolve();await step.commission();await step.refund();await step.commission()
  const totals=r=>[r.totals.clickCount,r.totals.qualifiedCount,r.totals.saleCount,r.totals.netCommissionCents]
  assert.deepEqual(totals(await read('report.run')),[1,1,1,1500])
  const observed=await write('tracking.observe',click)
  assert.deepEqual(await write('tracking.observe',click),observed)
  for(const [partnerId,expected,hidden] of [['sage',[0,1,1,1500],/stella/],['stella',[1,0,0,0],/sage|CRM-672/]]){
    const {token}=await member(state,partnerId)
    const report=await agent((name,args)=>state.tool(name,args,token)).read('report.run',{partnerId})
    assert.deepEqual(totals(report),expected)
    assert.doesNotMatch(JSON.stringify(report),hidden)
    assert.doesNotMatch(JSON.stringify(report),/private-event|site\/visit|crm\/qualification|cs_408|account-841/)
  }
})

async function disputedSettlement(p){
  const {step,state,write}=p
  await step.prepare('close-1')
  const receipt={id:'journal-1',batchId:'close-1',status:'settled',cents:2000,
    evidence:'finance/journal-1',occurredAt:iso(Date.now())}
  const paid=await write('payout.record_receipts',receipt)

  async function finance(partnerId){
    const {token}=await member(state,partnerId)
    return (name,data={},args={})=>state.tool(name,{data:{partnerId,...data},...args},token)
  }
  const affiliate=await finance('stella'),agency=await finance('sage')
  const portal='portal.read_partner_view'
  const [claim]=(await affiliate(portal)).structuredContent.result.claims
  assert.equal(claim.status,'not_credited')
  assert.deepEqual(claim.saleIds,['payment-408'])
  const sale={saleId:claim.saleIds[0]}
  const {revision,result}=(await affiliate('claim.explain',sale)).structuredContent
  assert.match(result.claims[0].reason,/named introduction ranks ahead/)
  assert.doesNotMatch(JSON.stringify(result),/sage|CRM-672|intro-672/)
  const args={revision,idempotency_key:'dispute'}
  const evidence={...sale,claimId:claim.id,evidence:'checkout/review-42'}
  const dispute=()=>affiliate('claim.record_dispute',evidence,args)
  const saved=(await dispute()).structuredContent
  assert.equal(saved.result.actor,'stella@example.test')
  assert.deepEqual((await dispute()).structuredContent,saved)
  const correction={...sale,claimId:claim.id,evidenceId:claim.id}
  assert.equal(error(await affiliate('claim.resolve',correction,{revision:saved.revision,idempotency_key:'rule'})).code,'forbidden')

  const review=await state.tool('claim.explain',{data:sale})
  assert.deepEqual(review.structuredContent.result.disputes,[saved.result])
  const owner=agent(state.tool,review.structuredContent.revision)
  return {owner,correction,review,affiliate,agency,portal,sale,saved,receipt,paid}
}

test('Finance disputes a lost claim and verifies a correction after settlement',async t=>{
  const p=await programme(t),{step,read}=p
  await step.intro();await step.sale();await step.code();await step.resolve();await step.commission()
  const {owner,correction,review,affiliate,agency,portal,sale,saved}=await disputedSettlement(p)
  await owner.write('claim.resolve',correction)
  await owner.write('commission.reconcile',{})
  await owner.write('claim.resolve',correction)
  assert.deepEqual((await owner.write('commission.reconcile',{})).lines,[])
  const {history,candidates}=await read('claim.explain',sale)
  assert.equal(history.length,2)
  assert.deepEqual(history[0],review.structuredContent.result.history[0])
  assert.equal(history[1].actor,'owner@example.test')
  assert.match(candidates[0].reason,/correction/)
  const batch=await owner.write('payout.prepare',{id:'corrected',partnerId:'stella',mode:'live',cutoff:iso(Date.now())})
  assert.equal(batch.availableToSubmitCents,0)
  assert.deepEqual(batch.withheld.map(row=>row.hold),['collection-reserved'])
  const credited=(await affiliate('claim.explain',sale)).structuredContent.result
  assert.match(credited.claims[0].reason,/correction credited this claim/)
  assert.deepEqual(credited.disputes,[saved.result])
  const revised=(await affiliate(portal)).structuredContent.result.finance
  assert.equal(revised.balance.outstandingCents,2000)
  assert.deepEqual(revised.balance.unstatedItemIds,[revised.items[0].id])
  assert.deepEqual(revised.statements,[])
  const line=(await affiliate('commission.explain',{lineId:revised.items[0].id})).structuredContent.result
  assert.deepEqual([line.line.basis,line.rule.rateBps,line.line.cents],[10000,2000,2000])
  assert.doesNotMatch(JSON.stringify([credited,revised,line]),/sage|CRM-672|journal-1|close-1/)
  const prior=(await agency(portal)).structuredContent.result.finance
  assert.deepEqual(prior.items.map(i=>[i.cents,i.adjusts]),[[2000,null],[-2000,prior.items[0].id]])
  assert.equal(prior.balance.outstandingCents,-2000)
  assert.equal(prior.statements[0].receipts[0].id,'journal-1')
  const lost=(await agency('claim.explain',sale)).structuredContent.result
  assert.match(lost.claims[0].reason,/correction/)
  assert.doesNotMatch(JSON.stringify([prior,lost]),/stella|cs_408|review-42/)
})

for(const refundFirst of [true,false]){
  test('Settled sale with refund '+(refundFirst?'before':'after')+' credit correction survives replay',async t=>{
    const dir=mkdtempSync(join(tmpdir(),'rattan-'))
    const p=await programme(t,join(dir,'book.sqlite'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const {step,at}=p
    await step.intro();await step.sale()
    const code=await step.code()
    for(const claimId of ['CRM-672',code.claimId]){
      await p.write('claim.record',{id:'qualified-'+claimId,claimId,status:'qualified',occurredAt:iso(at-5),evidence:'crm/qualified-'+claimId})
    }
    await step.resolve();await step.commission()
    const {owner,correction,agency,affiliate,portal,sale,receipt,paid}=await disputedSettlement(p)
    const refund={...p.refund,occurredAt:iso(Date.now())}
    const post=async fact=>{
      await owner.write('source.reconcile',{facts:[fact]})
      await owner.write('commission.reconcile',{})
    }
    if(refundFirst)await post(refund)
    await owner.write('claim.resolve',correction)
    await owner.write('commission.reconcile',{})
    if(!refundFirst)await post(refund)

    const rest={...refund,id:'refund-rest',cents:7500,occurredAt:iso(Date.now()),evidence:'stripe/re_rest'}
    for(const [fact,due] of [[refund,1500],[rest,0]]){
      if(fact===rest)await post(rest)
      const detail=await owner.read('commission.explain',sale)
      assert.deepEqual([detail.claim.id,detail.pending,detail.issues],[code.claimId,[],[]])
      const carry=await owner.write('payout.prepare',{id:'carry-'+fact.id,partnerId:'sage',mode:'live',cutoff:iso(Date.now())})
      assert.deepEqual([carry.lineIds,carry.cents,carry.availableToSubmitCents],[[],0,0])
      assert.equal(carry.withheld.reduce((total,row)=>total+row.remainingCents,0),-2000)
      const batch=await owner.write('payout.prepare',{id:'held-'+fact.id,partnerId:'stella',mode:'live',cutoff:iso(Date.now())})
      assert.deepEqual([batch.lineIds,batch.cents,batch.availableToSubmitCents],[[],0,0])
      assert.deepEqual(batch.withheld.map(row=>[row.cents,row.hold]),[
        [2000,'collection-reserved'],[-500,'nonpositive-balance'],...(due?[]:[[-1500,'nonpositive-balance']])])
      await p.state.reopen()
      await owner.write('payout.record_receipts',receipt)
      await owner.write('claim.resolve',correction)
      await post(fact)
      assert.deepEqual(await owner.read('commission.explain',sale),detail)
      const original=await owner.write('payout.export',{id:'close-1'})
      assert.deepEqual([original.status,original.settledCents,original.receipts.map(r=>r.id)],['settled',2000,['journal-1']])
      assert.deepEqual(original.receipts,paid.receipts)
      assert.equal(original.availableToSubmitCents,0)
      const replay=await owner.write('payout.prepare',{id:batch.id,partnerId:'stella',mode:'live',cutoff:batch.cutoff})
      assert.deepEqual([replay.withheld,replay.availableToSubmitCents],[batch.withheld,0])
      const report=await owner.read('report.run')
      assert.deepEqual([report.totals.qualifiedCount,report.totals.saleCount,report.totals.netBasisCents,
        report.totals.netCommissionCents,report.balances.settledCents,report.balances.pendingCents],
        [2,1,due===0?0:7500,due,2000,due-2000])
      for(const [who,partnerId,balance,hidden] of [[agency,'sage',-2000,/stella|cs_408|review-42/],
        [affiliate,'stella',due,/sage|CRM-672|journal-1|close-1/]]){
        const view=(await who(portal)).structuredContent.result.finance
        const own=(await who('report.run')).structuredContent.result
        assert.deepEqual([view.balance.outstandingCents,own.balances.pendingCents],[balance,balance])
        assert.ok(own.batches.every(row=>row.partnerId===partnerId&&row.reconciled))
        assert.doesNotMatch(JSON.stringify([view,own]),hidden)
        const foreign=detail.lines.find(line=>line.partnerId!==partnerId)
        assert.ok(error(await who('commission.explain',{lineId:foreign.id})))
        for(const item of view.items){
          const explanation=(await who('commission.explain',{lineId:item.id})).structuredContent.result
          assert.equal(explanation.line.cents,item.cents)
          assert.doesNotMatch(JSON.stringify(explanation),hidden)
        }
        if(who===agency){
          const [earned,reduction]=view.items
          assert.deepEqual(view.items.map(i=>[i.cents,i.reason,i.adjusts]),[
            [2000,'sale',null],...(refundFirst?[[-500,'refund',earned.id]]:[]),
            [-2000,'correction',earned.id],...(refundFirst?[[500,'correction',reduction.id]]:[])])
        }else{
          assert.deepEqual(view.items.map(i=>i.cents),due?[2000,-500]:[2000,-500,-1500])
          assert.deepEqual(own.exceptions,[])
        }
      }
      assert.deepEqual(report.exceptions,[])
      assert.ok(report.batches.every(row=>row.reconciled))
    }
    // Append independent synthetic copies after all command replays. The original
    // preparation revisions remain intact, including the pre-final-refund one.
    const db=p.state.env.DB
    const saved=await db.prepare('SELECT revision,body FROM rattan_revisions ORDER BY revision DESC LIMIT 1').first()
    const id='held-refund-034'
    const missed=[]
    let revision=saved.revision
    for(const [name,change] of Object.entries(contradictions)){
      const altered=contradict(JSON.parse(saved.body),id,change)
      await db.prepare('INSERT INTO rattan_revisions VALUES(?,?,?,?,?)')
        .bind(++revision,'fixture@example.test','fixture',iso(Date.now()),JSON.stringify(altered)).run()
      const company=await owner.read('report.run')
      const own=(await affiliate('report.run')).structuredContent.result
      assert.doesNotMatch(JSON.stringify(own),/sage|CRM-672|journal-1|close-1/)
      if(!checkReport(company,id,2000,false))missed.push('owner '+name)
      if(!checkReport(own,id,0,true))missed.push('finance '+name)
      assert.equal(company.batches.find(row=>row.id==='held-refund-rest').reconciled,true)
      if(name==='forged'){
        assert.equal(company.receipts.find(row=>row.id==='forged').reconciledSettledCents,0)
        const {csv}=(await affiliate('report.export')).structuredContent.result
        assert.match(csv,/batch_not_reconciled/)
        assert.doesNotMatch(csv,/forged|unsupported-transfer|sage|journal-1|close-1/)
        const other=(await agency('report.run')).structuredContent.result
        assert.doesNotMatch(JSON.stringify(other),/forged|stella|held-refund/)
        assert.equal(other.balances.pendingCents,-2000)
      }
    }
    assert.equal(await db.prepare('SELECT MAX(revision) AS revision FROM rattan_revisions').first('revision'),revision)
    assert.deepEqual(missed,[])
  })
}
