import { requireCompany } from '../access.ts'
import { activeLink } from './index.ts'
import { choice, observedAt } from '../claims/input.ts'
import type { Command, Data } from '../model.ts'

export const observe:Command=(book,input,ctx)=>{
  requireCompany(ctx)
  function string(key:string) {
    const value=input[key]
    if(typeof value!=='string'||!value.trim()||value.length>512)throw Error('Missing '+key)
    return value.trim()
  }
  const evidence=string('evidence')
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
      // This record is final, so a link that could not be kept must not be dropped in silence.
      if(input.linkId&&!checkout.linkId)throw Error('Supply linkSource "click" with consent true and clickedAt, or linkSource "checkout" for a link your checkout verified. Without consent leave linkId out')
      return retain('tracking.checkouts','saleId',checkout)
    }
    default:throw Error('Use destination, code, click or checkout evidence')
  }
}
