import { requireCompany } from './access.ts'
import { type Command, type Data, type Terms, type Partner, type Claim, type Fact } from './model.ts'
import { commands } from './decision/index.ts'
import { plan } from './commission/ledger.ts'

function text(input:Data,key:string) {
  const value=input[key]
  if(typeof value!=='string'||!value.trim()||value.length>100||/[\x00-\x1f]/.test(value))throw Error('Check the '+key+' field.')
  return value.trim()
}
function hundredths(s:string) {
  if(!/^\d{1,9}(\.\d{1,2})?$/.test(s))throw Error('Use positive amounts with up to two decimal places.')
  const [units,fraction='']=s.split('.')
  return Number(units)*100+Number(fraction.padEnd(2,'0'))
}
async function key(...values:string[]) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)))
  return 'shadow-'+Array.from(new Uint8Array(bytes).slice(0,16),n=>n.toString(16).padStart(2,'0')).join('')
}

// The shadow close describes historical membership. No live login, contact,
// delivery or batch is created from the supplied partner names or references.
export const shadow:Command=async(book,input,ctx)=>{
  requireCompany(ctx)
  const get=(k:string)=>text(input,k)
  const date=(k:string)=>{
    const raw=get(k)
    const value=new Date(raw+'T00:00:00.000Z').toISOString()
    if(value.slice(0,10)!==raw||value>ctx.now)throw Error('Use the actual historical dates.')
    return value
  }
  const acceptedAt=date('accepted'),introduced=date('introduced'),sold=date('sold'),returned=date('returned')
  const rateBps=hundredths(get('rate')),windowDays=Number(get('window')),amount=hundredths(get('amount')),refund=hundredths(get('offset'))
  if(!(acceptedAt<=introduced&&introduced<sold&&sold<=returned))throw Error('Check the order of the four dates. The introduction must precede checkout.')
  if(!Number.isSafeInteger(windowDays)||windowDays<1||Date.parse(sold)-Date.parse(introduced)>windowDays*86400000)
    throw Error('The introduction is outside the attribution window.')
  if(rateBps<=0||rateBps>10000||refund<=0||refund>=amount)throw Error('Use a valid percentage and a partial refund smaller than the collection.')
  const programme=get('programme'),offering=get('offering'),evidence=get('terms')
  if(get('agency').toLowerCase()===get('affiliate').toLowerCase())throw Error('Identify two distinct partners.')
  const saleId=await key('sale',get('sale')),refundId=await key('refund',get('refund'))
  const customer=await key('account',get('customer'))
  const signature=await key(...Object.keys(input).sort().map(k=>get(k)))
  const prior=book.extra.shadow?.find(s=>s.saleId===saleId)
  if(prior?.signature===signature)return {partnerId:prior.partnerId,saleId}
  if(prior||book.facts.some(f=>f.id===saleId||f.id===refundId||f.customer===customer&&f.offering===offering))
    throw Error('This opportunity, payment or refund is already recorded. Reconcile changes against the original.')
  let partnerId=''
  for(const track of ['agency','affiliate'] as const) {
    const agency=track==='agency'
    const name=get(track)
    const termsId=await key(track,programme,offering,evidence)
    const terms:Terms={id:termsId,programme,track,offering,effectiveAt:acceptedAt,windowDays,holdDays:0,
      renewalDays:0,rateBps,bounty:0,minimum:0,disclosure:evidence,precedence:'introduction',bountyRefund:'full'}
    const partner:Partner={id:await key(name,termsId),name,termsId,acceptedAt,evidence,contacts:[]}
    const existing=book.terms.find(t=>t.id===termsId)
    if(existing&&JSON.stringify(existing)!==JSON.stringify(terms))throw Error('The terms reference conflicts with the saved version.')
    if(!existing)book.terms.push(terms)
    if(!book.partners.some(p=>p.id===partner.id))book.partners.push(partner)
    const claim:Claim={id:await key(saleId,track),partnerId:partner.id,customer,offering,
      kind:agency?'introduction':'code',occurredAt:agency?introduced:sold,
      evidence:get(agency?'intro':'code'),actor:name,termsId}
    book.claims.push(claim)
    if(agency)partnerId=partner.id
  }
  const sale:Fact={id:saleId,saleId,customer,offering,occurredAt:sold,kind:'sale',cents:amount,evidence:get('sale'),mode:'shadow'}
  book.facts.push(sale,{...sale,id:refundId,occurredAt:returned,kind:'refund',cents:refund,evidence:get('refund')})
  await commands['claim.resolve'](book,{saleId},ctx)
  // Keep pending changes to other sales out of a one-sale comparison.
  const {lines,audit}=plan(book)
  for(const line of lines) {
    if(line.saleId!==saleId)continue
    book.lines.push(line)
    const source=audit.find(entry=>entry.lineId===line.id)
    if(!source)throw Error('Commission evidence missing')
    ;(book.extra.commission??=[]).push(source)
  }
  if(!book.lines.some(l=>l.saleId===saleId&&l.partnerId===partnerId))throw Error('The evidence did not establish an entitlement.')
  ;(book.extra.shadow??=[]).push({saleId,partnerId,signature})
  return {partnerId,saleId}
}
