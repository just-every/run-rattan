import { plan } from './commission/ledger.ts'
import { commands as payout } from './payout/index.ts'
import type { Book, Command, Data } from './model.ts'

function available(book:Book,partnerId:unknown,mode:unknown) {
  const changes=plan(book)
  if(changes.lines.some(l=>l.partnerId===partnerId&&l.mode===mode))
    throw Error('Reconcile the pending commission changes first.')
  if(mode!=='live')return
  for(const record of book.extra.migration??[]){
    const activation=record.activation as {plan:{cutoff:string;funding:{partnerId:string;owner:string}[]}}|undefined
    if(!activation)continue
    const assignment=activation.plan.funding.find(f=>f.partnerId===partnerId)
    if(!assignment)continue
    const cutoff=activation.plan.cutoff
    const rollback=record.rollback as Data|undefined
    if(book.lines.some(l=>l.partnerId===partnerId&&l.mode==='live'&&
      (l.occurredAt<=cutoff||rollback&&l.occurredAt>=String(rollback.cutoff))))
      throw Error('Reconcile the imported obligation and funding cutoff before preparing another batch.')
  }
}

export const prepare:Command=(book,input,ctx)=>{
  available(book,input.partnerId,input.mode)
  return payout['payout.prepare'](book,input,ctx)
}

export const receipt:Command=(book,input,ctx)=>{
  const batch=book.batches.find(b=>b.id===input.batchId)
  if(batch&&!book.receipts.some(r=>r.batchId===batch.id&&r.evidence===input.evidence))
    available(book,batch.partnerId,batch.mode)
  return payout['payout.record_receipts'](book,input,ctx)
}
