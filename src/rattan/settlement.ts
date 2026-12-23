import { duplicateNotices } from './billing/duplicates.ts'
import { plan } from './commission/ledger.ts'
import { contested } from './decision/rivals.ts'
import { commands as payout, planReceipt } from './payout/index.ts'
import { openThere, paidThere } from './payout/outside.ts'
import { undecidedFor } from './payout/undecided.ts'
import { wentBack } from './migration/went-back.ts'
import { Closed, type Batch, type Book, type Command, type Context, type Data, type Fact } from './model.ts'

function available(book:Book,partnerId:unknown,mode:unknown) {
  // The old tool enters what it missed and pays it, so nothing earned here in between is payable twice.
  if(mode==='live'&&wentBack(book,partnerId))throw new Closed('This programme went back to its old tool, which pays this partner after the funding cutoff. Nothing more is payable here.',
    'Do not send this again. The old tool pays this partner. If a transfer had already left from here, record what became of it as settled or failed with rattan.payout.record_receipts.')
  const changes=plan(book)
  const affected=new Set(book.lines.filter(line=>line.partnerId===partnerId&&line.mode===mode).map(line=>line.saleId))
  const open=changes.issues.find(issue=>affected.has(issue.saleId))
  if(open)throw Error(`Resolve the source discrepancy before releasing this balance. Sale ${open.saleId}: ${open.reason}.`)
  if(changes.lines.some(l=>l.partnerId===partnerId&&l.mode===mode))
    throw Error('Reconcile the pending commission changes first.')
  if(mode!=='live')return
  for(const record of book.extra.migration??[]){
    const activation=record.activation as {plan:{cutoff:string;funding:{partnerId:string;owner:string}[]}}|undefined
    if(!activation)continue
    // A carried activation reconciled this obligation and closed it at the source.
    if(record.carried)continue
    const assignment=activation.plan.funding.find(f=>f.partnerId===partnerId)
    if(!assignment)continue
    const cutoff=activation.plan.cutoff
    const rollback=record.rollback as Data|undefined
    if(book.lines.some(l=>l.partnerId===partnerId&&l.mode==='live'&&
      (l.occurredAt<=cutoff||rollback&&l.occurredAt>=String(rollback.cutoff))))
      throw Error('Reconcile the imported obligation and funding cutoff before preparing another batch.')
  }
}

// Preserve comparison statements and external references without offering a
// test balance or an amount awaiting adjustment for external submission.
function statement(book:Book,result:Data){
  if(result.mode!=='live')return {...result,availableToSubmitCents:0}
  try{
    available(book,result.partnerId,result.mode)
    return result
  }catch(error){
    return {...result,availableToSubmitCents:0,stale:true,holdReason:(error as Error).message}
  }
}

export const exportStatement:Command=(book,input,ctx)=>
  statement(book,payout['payout.export'](book,input,ctx) as Data)

export const prepare:Command=(book,input,ctx)=>{
  available(book,input.partnerId,input.mode)
  const result=statement(book,payout['payout.prepare'](book,input,ctx) as Data)
  const there=paidThere(result as unknown as Batch)
  const paying=(result.lines as {saleId:string;remainingCents:number}[]).map(row=>({saleId:row.saleId,partnerId:String(result.partnerId),cents:row.remainingCents}))
  return {...result,...undecidedFor(book,plan(book).issues,String(result.partnerId),result.mode as Fact['mode'],String(result.cutoff)),...(there>0&&{paidAtOldTool:{cents:there,stillOpenCents:openThere(book,String(result.partnerId))}}),
    ...duplicateNotices(book,paying),...contested(book,paying)}
}

function checkSubmission(book:Book,input:Data){
  const batch=book.batches.find(b=>b.id===input.batchId)
  if(input.status==='submitted'&&batch&&!book.receipts.some(r=>r.batchId===batch.id&&r.evidence===input.evidence))
    available(book,batch.partnerId,batch.mode)
}

export function receiptEvidence(book:Book,input:Data,ctx:Context){
  const {item}=planReceipt(book,input,ctx)
  checkSubmission(book,input)
  return item
}

export const receipt:Command=(book,input,ctx)=>{
  checkSubmission(book,input)
  return statement(book,payout['payout.record_receipts'](book,input,ctx) as Data)
}
