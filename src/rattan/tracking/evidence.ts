import { requireCompany } from '../access.ts'
import { correctCheckout, held, takenAway } from './correction.ts'
import { activeLink } from './index.ts'
import { choice, observedAt } from '../claims/input.ts'
import type { Book, Command, Context, Data } from '../model.ts'

/**
 * One sale keeps one checkout record. A later look can add the code or the link
 * the first one missed, and additions keeps who added what. Only a correction with a reason changes what stands there.
 */
function keepCheckout(book:Book,checkout:Data,ctx:Context,reason?:string):Data {
  const rows=book.extra['tracking.checkouts']??=[]
  const kept=rows.find(row=>row.saleId===checkout.saleId)
  if(reason!==undefined)return correctCheckout(book,kept,checkout,reason,ctx)
  const same=(data:unknown)=>JSON.stringify(data)===JSON.stringify(checkout)
  if(!kept){
    const record={...checkout,data:checkout,actor:ctx.actor,recordedAt:ctx.now}
    rows.push(record)
    return record
  }
  const additions=(kept.additions??[]) as Data[]
  if(same(kept.data)||additions.some(row=>same(row.data))||takenAway(kept,same))return kept
  const {id:_id,evidence:_evidence,...seen}=checkout
  const adds=(seen.code!==undefined&&kept.code===undefined)||(seen.linkId!==undefined&&kept.linkId===undefined)
  if(!adds||Object.entries(seen).some(([key,value])=>kept[key]!==undefined&&kept[key]!==value)){
    throw Error(`Conflicting tracking evidence. The checkout record of this sale holds ${held(kept)} at ${kept.occurredAt}. A second record can only add a code or a link that is missing, with the same occurredAt. If what stands there is wrong, send the whole right record with a reason`)
  }
  return Object.assign(kept,{...seen,additions:[...additions,{data:checkout,evidence:checkout.evidence,actor:ctx.actor,recordedAt:ctx.now}]})
}

export const observe:Command=(book,input,ctx)=>{
  requireCompany(ctx)
  function string(key:string) {
    const value=input[key]
    if(typeof value!=='string'||!value.trim()||value.length>512)throw Error('Missing '+key)
    return value.trim()
  }
  const evidence=string('evidence')
  if(input.reason!==undefined&&input.kind!=='checkout')throw Error('Only a checkout can be corrected with a reason')
  function retain(group:string,identity:string,data:Data):Data{
    const rows=book.extra[group]??=[]
    const prior=rows.find(r=>r[identity]===data[identity])
    if(prior){
      if(JSON.stringify(prior.data)!==JSON.stringify(data))throw Error('Conflicting tracking evidence')
      return prior
    }
    const record={...data,data,actor:ctx.actor,recordedAt:ctx.now}
    rows.push(record)
    return record
  }
  switch(input.kind){
    case 'destination':{
      const url=new URL(string('url'))
      if(url.protocol!=='https:'||url.username||url.password)throw Error('Use a public HTTPS product page')
      return retain('tracking.targets','url',{url:url.href,evidence})
    }
    case 'code':return retain('tracking.codes','code',{code:string('code'),evidence})
    case 'click':{
      if(input.consent!==true)throw Error('Click evidence requires verified consent')
      const linkId=string('linkId')
      const occurredAt=new Date(observedAt(input,'occurredAt',ctx.now)).toISOString()
      const mode=choice(input,'mode',['live','shadow','test'])
      const {partnerId,termsId}=activeLink(book,linkId,occurredAt)
      const row=retain('tracking.clicks','id',{
        id:string('id'),linkId,partnerId,termsId,occurredAt,mode,consent:true,evidence,
      })
      row.observationId??=crypto.randomUUID()
      return {id:row.id,observationId:row.observationId,partnerId,termsId,occurredAt,mode}
    }
    case 'checkout':{
      const saleId=string('saleId')
      const sale=book.facts.find(f=>f.id===saleId&&f.kind==='sale')
      const occurredAt=string('occurredAt')
      if(!sale||!Number.isFinite(Date.parse(occurredAt))||Date.parse(occurredAt)>Date.parse(sale.occurredAt))throw Error('Match the checkout to a collection')
      const checkout:Data={id:string('id'),saleId,occurredAt,evidence}
      if(input.code)checkout.code=string('code')
      if(input.linkId&&input.linkSource==='checkout'){
        checkout.linkSource='checkout'
        checkout.linkId=string('linkId')
      }
      if(input.linkId&&input.linkSource==='click'&&input.consent===true){
        checkout.consent=true
        checkout.linkSource='click'
        checkout.linkId=string('linkId')
        checkout.clickedAt=string('clickedAt')
      }
      // A link that could not be kept must not be dropped in silence.
      if(input.linkId&&!checkout.linkId)throw Error('Supply linkSource "click" with consent true and clickedAt, or linkSource "checkout" for a link your checkout verified. Without consent leave linkId out')
      // A mistyped link would leave the sale without credit, or give it to the code alone.
      if(checkout.linkId&&!book.extra.tracking?.some(link=>link.id===checkout.linkId))throw Error(`No link ${checkout.linkId} was issued here, so nothing was recorded${checkout.code?', the code '+checkout.code+' neither':''}. The IDs of a partner’s links are in links of portal.read_partner_view` +
        (checkout.code?'. If you cannot find the right one, send this checkout again without linkId, linkSource, clickedAt and consent, so that the code is recorded. You can add the link later with the same occurredAt':''))
      return keepCheckout(book,checkout,ctx,input.reason===undefined?undefined:string('reason'))
    }
    default:throw Error('Use destination, code, click or checkout evidence')
  }
}
