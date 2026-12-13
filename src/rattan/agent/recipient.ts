import { acceptanceFor, email } from '../membership/records.ts'
import type { Book, Data, Context, Command } from '../model.ts'
import { scope } from '../access.ts'
import { commands } from '../membership/index.ts'

// Reading one's own offer requires no prior membership. Agency authority is
// never inferred from an invitation or from the caller's supplied partner ID.
export function recipient(book:Book,data:Data,actor:string,origin:string,now:string) {
  if(data.partnerId!==undefined)throw Error('Choose the enrolment source only')
  const context:Context={actor,role:'sales',origin,now}
  const source=commands['partner.read'](book,data,context) as Data
  if(source.acceptedAt){
    const record=acceptanceFor(book,data.inviteId?'invite':'application',String(source.id))
    if(!record||record.actor!==email(actor))throw Error('No matching acceptance')
    return scope(book,actor,false,record.partnerId,origin,now)
  }
  return context
}

// Only the native recipient form can create fresh assent. The agent may
// attach the original receipt to its reconciliation after the person returns.
export const reconcileAcceptance:Command=(book,input,ctx)=>{
  const kind=input.inviteId?'invite':'application'
  const record=acceptanceFor(book,kind,String(input.inviteId??input.applicationId))
  if(!record||record.actor!==email(ctx.actor)||record.termsId!==input.termsId||
    record.partnerId!==ctx.partnerId||input.evidence!==undefined&&record.evidence!==input.evidence)
    throw Error('Verified recipient assent required')
  const {partnerId,termsId,sourceId,at,actor,evidence}=record
  return {partnerId,termsId,sourceId,at,actor,evidence}
}
