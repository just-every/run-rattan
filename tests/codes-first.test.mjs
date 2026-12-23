// A customer can click one partner's link and use another partner's code. The terms decide who earns.
import test from 'node:test'
import assert from 'node:assert/strict'
import { requestWords } from '../src/rattan/agent/request/index.ts'
import { commands } from '../src/rattan/commands.ts'
import { emptyBook } from '../src/rattan/model.ts'

const start=Date.parse('2026-01-01T00:00:00Z')
const day=n=>new Date(start+n*86400000).toISOString()
const page=partner=>'https://shop.example/annual?ref='+partner

function shop(precedence) {
  const book=emptyBook()
  let at=1
  const run=(name,data={},now=at)=>{
    at=now
    return commands[name](book,data,{actor:'owner@example.test',now:day(now),origin:'https://rattan.test',role:'owner'})
  }
  run('programme.publish',{id:'terms',programme:'Creators',track:'affiliate',offering:'Annual',effectiveAt:'2026-01-01',
    windowDays:30,holdDays:0,renewalDays:365,rateBps:1000,bounty:0,minimum:0,precedence,bountyRefund:'prorate',
    eligibleCustomers:'any',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
    promotion:'Use approved materials.',disclosure:'I may earn a commission.'})
  const link={}
  for(const id of ['linker','coder']){
    run('partner.set_membership',{id,name:id,termsId:'terms',acceptedAt:day(1),evidence:'agreement/'+id,contacts:[{email:id+'@example.test',role:'finance'}]})
    run('tracking.observe',{kind:'destination',url:page(id),evidence:'site/'+id})
    link[id]=run('tracking.issue',{partnerId:id,url:page(id),expiresAt:day(300),requestId:id}).id
  }
  run('tracking.observe',{kind:'code',code:'CODER10',evidence:'shop/codes'})
  run('tracking.map_code',{id:link.coder,code:'CODER10'})
  const pay=(id,on,customer='ash')=>run('source.reconcile',{facts:[{id,saleId:id,kind:'sale',customer,offering:'Annual',
    occurredAt:day(on),mode:'live',cents:10000,evidence:'bank/'+id}]},on)
  const earned=()=>Object.fromEntries(['linker','coder'].map(id=>
    [id,book.lines.filter(line=>line.partnerId===id).reduce((sum,line)=>sum+line.cents,0)]))
  return {book,run,link,pay,earned}
}

test('one checkout with a code and an earlier link credits one partner under each order of precedence',()=>{
  for(const [precedence,winner,reason] of [['code','coder','code-precedence'],['first','linker','first-precedence'],
    ['introduction',null,'no-tracking-precedence']]) {
    const {book,run,link,pay,earned}=shop(precedence)
    pay('pay-1',10)
    run('tracking.observe',{kind:'checkout',id:'checkout-1',saleId:'pay-1',code:'CODER10',linkId:link.linker,linkSource:'click',
      consent:true,clickedAt:day(5),occurredAt:day(9),evidence:'shop/checkout-1'})
    const inspected=run('tracking.inspect',{saleId:'pay-1'})
    assert.deepEqual([inspected.status,inspected.reason],[winner?'attributed':'unresolved',reason])
    const {claimId}=run('claim.resolve',{saleId:'pay-1'})
    assert.equal(claimId,inspected.claimId)
    assert.equal(book.claims.find(claim=>claim.id===claimId)?.partnerId??null,winner)
    run('commission.reconcile')
    assert.deepEqual(earned(),{linker:winner==='linker'?1000:0,coder:winner==='coder'?1000:0},precedence)
  }
})

test('an introduction wins, then a code at checkout, then a link, and each loser reads why',()=>{
  const {book,run,link,pay}=shop('introduction-code-link')
  const {publishedAt:_,publishedBy:_by,...terms}=book.terms[0]
  run('programme.publish',{...terms,id:'agency',track:'agency'})
  run('partner.set_membership',{id:'introducer',name:'introducer',termsId:'agency',acceptedAt:day(1),evidence:'agreement/introducer',contacts:[{email:'introducer@example.test',role:'sales'}]})
  // The link is always the oldest evidence and the introduction the newest.
  for(const [customer,introduced,code,winner] of [['ash',true,true,'introducer'],['birch',false,true,'coder'],['cedar',false,false,'linker']]) {
    const saleId='pay-'+customer
    pay(saleId,10,customer)
    if(introduced)run('claim.record',{id:'intro',partnerId:'introducer',actor:'introducer@example.test',customer,offering:'Annual',kind:'introduction',occurredAt:day(9),evidence:'crm/intro'},10)
    run('tracking.observe',{kind:'checkout',id:'checkout-'+customer,saleId,...code?{code:'CODER10'}:{},linkId:link.linker,linkSource:'click',
      consent:true,clickedAt:day(5),occurredAt:day(9),evidence:'shop/'+customer})
    // An older version that did not know these terms left the sale to nobody. Inspected here it finds its partner.
    if(customer==='birch')book.extra['tracking.attributions'].push({saleId,claimId:null,status:'unattributed',reason:'no-eligible-source',candidates:[{kind:'code',identifier:'CODER10',status:'excluded',reason:'missing-effective-terms'}]})
    const found=run('tracking.inspect',{saleId}).claimId
    assert.equal(run('tracking.inspect',{saleId}).claimId,found)
    const {claimId}=run('claim.resolve',{saleId})
    assert.equal(book.claims.find(claim=>claim.id===claimId)?.partnerId,winner,customer)
  }
  const beaten=run('claim.explain',{saleId:'pay-ash'}).candidates.find(row=>row.claim.partnerId==='coder')
  assert.match(beaten.reason,/^A named introduction ranks ahead/)
})

test('a code found after the link was recorded moves the credit as the terms say, and nothing recorded changes',()=>{
  for(const [precedence,winner] of [['code','coder'],['first','linker']]) {
    const {book,run,link,pay,earned}=shop(precedence)
    const seen={kind:'checkout',saleId:'pay-1',occurredAt:day(9)}
    const click={...seen,id:'came-by',linkId:link.linker,linkSource:'click',consent:true,clickedAt:day(5),evidence:'shop/link'}
    const code={...seen,id:'typed',code:'CODER10',evidence:'shop/code'}
    const settle=()=>{ run('tracking.inspect',{saleId:'pay-1'}); run('claim.resolve',{saleId:'pay-1'}); run('commission.reconcile') }
    pay('pay-1',10)
    run('tracking.observe',click)
    settle()
    assert.deepEqual(earned(),{linker:1000,coder:0})

    run('tracking.observe',code)
    const held=structuredClone(book.extra['tracking.checkouts'])
    run('tracking.observe',click)
    run('tracking.observe',code)
    assert.deepEqual(book.extra['tracking.checkouts'],held,'Each record sent again changes nothing')
    assert.deepEqual([held.length,held[0].evidence,held[0].additions[0].evidence],[1,'shop/link','shop/code'])
    settle(); settle()
    assert.deepEqual(earned(),{linker:winner==='linker'?1000:0,coder:winner==='coder'?1000:0},precedence)
    assert.equal(book.claims.length,winner==='coder'?2:1)
    assert.deepEqual(run('report.run',{mode:'live'}).exceptions,[])

    // What stands there cannot be replaced, and the refusal says what it is.
    for(const other of [{...code,id:'other',code:'OTHER'},{...code,id:'other',occurredAt:day(8)},{...click,id:'other',linkId:link.coder}])
      assert.throws(()=>run('tracking.observe',other),/holds code CODER10 and link .* can only add a code or a link that is missing/)
  }
})

test('a lost link is recorded as a checkout, because a named claim would earn nothing under affiliate terms',()=>{
  const {run,link,pay,earned}=shop('code')
  pay('pay-1',10)
  assert.throws(()=>run('claim.record',{id:'by-mail',partnerId:'linker',customer:'ash',offering:'Annual',kind:'introduction',
    occurredAt:day(5),actor:'linker@example.test',evidence:'mail/ash'}),/Affiliate terms pay for links and codes.*tracking\.observe/)
  const lost={kind:'checkout',id:'invoice-1',saleId:'pay-1',linkId:link.linker,linkSource:'checkout',occurredAt:day(9),evidence:'mail/ash'}
  // A mistyped link leaves no record behind, so the right one still finds its place.
  assert.throws(()=>run('tracking.observe',{...lost,linkId:'link-linker'}),/No link link-linker was issued here.*portal\.read_partner_view$/)
  // A good code beside it is not lost in silence. The refusal says how to credit it now and how to add the link later.
  assert.throws(()=>run('tracking.observe',{...lost,code:'CODER10',linkId:'link-linker'}),
    /nothing was recorded, the code CODER10 neither.*send this checkout again without linkId, linkSource, clickedAt and consent.*add the link later with the same occurredAt/)
  run('tracking.observe',lost)
  run('tracking.inspect',{saleId:'pay-1'})
  run('claim.resolve',{saleId:'pay-1'})
  run('commission.reconcile')
  assert.deepEqual(earned(),{linker:1000,coder:0})
})

test('a wrong code on a recorded checkout is corrected with a reason, and money already listed is named',async()=>{
  const {book,run,link,pay,earned}=shop('code')
  const wrong={kind:'checkout',id:'checkout-1',saleId:'pay-1',code:'CODER10',occurredAt:day(9),evidence:'shop/1'}
  const right={...wrong,code:undefined,linkId:link.linker,linkSource:'checkout',evidence:'shop/1-checked',reason:'Read from the wrong row'}
  const settle=()=>{ run('tracking.inspect',{saleId:'pay-1'}); run('claim.resolve',{saleId:'pay-1'}); return run('commission.reconcile') }
  pay('pay-1',10)
  assert.throws(()=>run('tracking.observe',right),/no checkout record of this sale to correct/)
  run('tracking.observe',wrong)
  settle()
  assert.deepEqual(earned(),{linker:0,coder:1000})
  run('payout.prepare',{id:'feb',partnerId:'coder',mode:'live',cutoff:day(20)},20)
  run('payout.record_receipts',{id:'r1',batchId:'feb',status:'settled',cents:1000,evidence:'bank/feb',occurredAt:day(20)})
  // The owner reads both sides and what already went out, each on a line of its own.
  const {items}=await requestWords('tracking.observe','',{book,data:right,ctx:{actor:'owner@example.test',role:'owner',now:day(20),origin:'https://rattan.test'}})
  assert.match(items[2],/^Until now: code CODER10 of /)
  assert.match(items[3],/^From now on: a link of /)
  assert.match(items[5],/^Already in a payout to .*: USD 10\.00 for this sale in feb$/)
  assert.match(items[7],/right partner’s share then waits/)
  assert.ok(items.every(item=>item.length<=160))

  assert.throws(()=>run('tracking.observe',{...right,occurredAt:day(8)}),/keeps the time/)
  assert.throws(()=>run('tracking.observe',{...wrong,evidence:'shop/again',reason:'No change'}),/Nothing to correct.*code CODER10/)
  const answer=run('tracking.observe',right)
  assert.deepEqual(answer.alreadyInPayouts,[{batchId:'feb',partnerId:'coder',cents:1000}])
  assert.match(answer.next,/tracking\.inspect, claim\.resolve and commission\.reconcile/)
  const [record]=book.extra['tracking.checkouts']
  assert.deepEqual([record.code,record.linkId,record.corrections[0].previous.code,record.corrections[0].reason],[undefined,link.linker,'CODER10','Read from the wrong row'])
  run('tracking.observe',right)
  assert.equal(record.corrections.length,1,'The same correction sent again changes nothing')

  // Between the two steps the open credit is named, never settled by itself.
  run('tracking.inspect',{saleId:'pay-1'})
  assert.match(run('commission.reconcile').issues[0].reason,/credited claim has since been excluded\. Run claim\.resolve/)
  assert.deepEqual(earned(),{linker:0,coder:1000})
  settle(); settle()
  assert.deepEqual(earned(),{linker:1000,coder:0})
  assert.match(run('claim.explain',{saleId:'pay-1'}).candidates.find(row=>row.claim.partnerId==='coder').reason,/corrected on the checkout/)
  assert.deepEqual(run('commission.reconcile'),{lines:[],issues:[]})
  // Nobody is paid twice for the sale. The right partner's share waits for the return of the wrong payment, as the answer said.
  const wait=run('payout.prepare',{id:'mar',partnerId:'linker',mode:'live',cutoff:day(20)})
  assert.deepEqual([wait.cents,wait.withheld[0].hold],[0,'collection-reserved'])
  run('payout.record_receipts',{id:'r2',batchId:'feb',status:'returned',cents:1000,evidence:'bank/feb',returnEvidence:'bank/feb-back',occurredAt:day(20)})
  run('payout.record_receipts',{id:'r3',batchId:'feb',status:'failed',cents:0,evidence:'bank/feb',occurredAt:day(20)})
  assert.equal(run('payout.prepare',{id:'mar-2',partnerId:'linker',mode:'live',cutoff:day(20)}).cents,1000)

  // An import that repeats the wrong record does not bring it back.
  run('tracking.observe',wrong)
  settle()
  assert.deepEqual(earned(),{linker:1000,coder:0})

  // Corrected back, the first partner earns again under a new claim. An older correction sent again changes nothing.
  run('tracking.observe',{...wrong,reason:'The first look was right'})
  settle()
  run('tracking.observe',right)
  settle()
  assert.deepEqual([earned(),record.corrections.length],[{linker:0,coder:1000},2])

  // A code that was added wrongly goes away with the first record and a reason.
  pay('pay-2',10)
  const byLink={kind:'checkout',id:'checkout-2',saleId:'pay-2',linkId:link.linker,linkSource:'checkout',occurredAt:day(9),evidence:'shop/2'}
  run('tracking.observe',byLink)
  run('tracking.observe',{...wrong,id:'checkout-2b',saleId:'pay-2',evidence:'shop/2b'})
  const first=run('tracking.observe',{...byLink,reason:'The code was of another order'})
  assert.deepEqual([first.code,first.linkId,first.alreadyInPayouts],[undefined,link.linker,[]])
  // The failed payout is no money that went out. The owner reads what is stored, also when it was sent with a stray space.
  const both={...wrong,code:'CODER10 ',linkId:link.linker,linkSource:'checkout',evidence:'shop/both',reason:'Both. '.repeat(60)}
  const last=await requestWords('tracking.observe','',{book,data:both,ctx:{actor:'owner@example.test',role:'owner',now:day(20),origin:'https://rattan.test'}})
  assert.deepEqual([last.items[3],last.items[5]],['From now on: code CODER10 of coder and a link of linker','Already in a payout to linker: USD 10.00 for this sale in mar-2'])
  assert.ok(last.items.every(item=>item.length<=160))
})

test('the right partner is paid once the wrong payment has come off, and no other sale pays for it',()=>{
  const {run,link,pay,earned}=shop('code')
  const settle=saleId=>{ run('tracking.inspect',{saleId}); run('claim.resolve',{saleId}); run('commission.reconcile') }
  const checkout=(saleId,partnerId,more)=>{
    run('tracking.observe',{kind:'checkout',id:'c-'+saleId,saleId,linkId:link[partnerId],linkSource:'checkout',occurredAt:day(9),evidence:'shop/'+saleId,...more})
    settle(saleId)
  }
  const sell=(saleId,on,partnerId)=>{ pay(saleId,on,saleId); checkout(saleId,partnerId) }
  const close=(id,partnerId,on)=>{
    const {cents,withheld}=run('payout.prepare',{id,partnerId,mode:'live',cutoff:day(on)},on)
    if(cents)run('payout.record_receipts',{id:'r-'+id,batchId:id,status:'settled',cents,evidence:'bank/'+id,occurredAt:day(on)},on)
    return [cents,withheld.map(row=>[row.saleId,row.remainingCents,row.hold])]
  }
  sell('one',10,'coder'); sell('own',10,'linker')
  assert.deepEqual(close('feb','coder',20),[1000,[]])
  checkout('one','linker',{reason:'Wrong row'})
  assert.deepEqual(close('early','linker',21),[1000,[['one',1000,'collection-reserved']]])
  // Taken away and given back, the held share costs the partner nothing on its next sale.
  checkout('one','coder',{reason:'It was right',evidence:'shop/look-2'})
  sell('next',22,'linker')
  assert.deepEqual(close('kept','linker',23),[1000,[['one',1000,'collection-reserved'],['one',-1000,'nonpositive-balance']]])
  checkout('one','linker',{reason:'Checked with the buyer',evidence:'shop/look-3'})
  // The next payout of the partner who was paid wrongly takes the sum back. Then the right one is paid, once.
  sell('two',24,'coder'); sell('three',24,'coder')
  assert.deepEqual([close('mar','coder',25),close('free','linker',25),close('again','linker',26)],[[1000,[]],[1000,[]],[0,[]]])
  assert.deepEqual(earned(),{linker:3000,coder:2000})
  // The bank can still send the first transfer back, and it is paid once more on the same statement.
  const event=(id,status,more)=>run('payout.record_receipts',{id,batchId:'feb',status,cents:1000,evidence:'bank/feb',occurredAt:day(27),...more},27).status
  assert.deepEqual([event('back','returned',{returnEvidence:'bank/feb-back'}),event('repeat','settled',{evidence:'bank/feb-2'})],['returned','settled'])
  assert.deepEqual([close('end-coder','coder',40),close('end-linker','linker',40)],[[0,[]],[0,[]]])
})

test('a sale an earlier version credited to the link stays, and its next payment names both ways to settle it',()=>{
  const older=()=>{
    const s=shop('code')
    const claim={customer:'ash',offering:'Annual',actor:'owner@example.test',termsId:'terms'}
    s.book.claims.push({...claim,id:'click',partnerId:'linker',kind:'link',occurredAt:day(5),evidence:'old/click'},
      {...claim,id:'code',partnerId:'coder',kind:'code',occurredAt:day(9),evidence:'old/code'})
    s.pay('pay-1',10)
    // Until 0.1.31 a code did not rank ahead of an earlier link, so this is what it recorded.
    const decision={saleId:'pay-1',claimId:'click',considered:['click','code'],reason:'Eligible link claim selected under code precedence.'}
    s.book.decisions.push(decision)
    s.book.extra.decision=[{...decision,actor:'owner@example.test',occurredAt:day(10)}]
    s.run('commission.reconcile')
    assert.deepEqual(s.earned(),{linker:1000,coder:0})
    return s
  }
  for(const [settle,after] of [[{saleId:'pay-1'},{linker:0,coder:2000}],
    [{saleId:'pay-1',claimId:'click',evidenceId:'click'},{linker:2000,coder:0}]]) {
    const {run,pay,earned}=older()
    const {current,evaluated}=run('claim.explain',{saleId:'pay-1'})
    assert.deepEqual([current.claimId,evaluated.claimId],['click','code'])
    // One read finds every such sale, also when no later payment has come.
    const flagged=()=>run('report.run',{mode:'live'}).exceptions.filter(row=>row.code==='stale_credit_decision').map(row=>row.recordId)
    assert.deepEqual(flagged(),['pay-1'])
    pay('pay-2',40)
    run('claim.resolve',{saleId:'pay-2'})
    const {lines,issues}=run('commission.reconcile')
    assert.deepEqual([lines,issues.map(issue=>issue.saleId)],[[],['pay-2']])
    assert.match(issues[0].reason,/Nobody earns it yet\. Read claim\.explain for the first sale, pay-1\./)
    assert.deepEqual(earned(),{linker:1000,coder:0},'the decided sale keeps its credit')
    run('claim.resolve',settle)
    run('claim.resolve',{saleId:'pay-2'})
    assert.deepEqual(run('commission.reconcile').issues,[])
    assert.deepEqual(earned(),after)
    assert.deepEqual(run('commission.reconcile'),{lines:[],issues:[]})
    assert.deepEqual(run('report.run',{mode:'live'}).exceptions,[])
  }
})
