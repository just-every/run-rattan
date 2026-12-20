import { isCompany } from '../access.ts'
import type { Command, Data } from '../model.ts'
import { object, text } from './validation.ts'
import { readPlan, readEvidence, subjectFor, materialsFor } from './sources.ts'

// Only an installation-controlled service binding can supply authority and
// read-back records. Neither the caller nor a partner can select the origin.
export function feed(source:{fetch(request:Request):Promise<Response>}|undefined):Command {
  return async(book,input,ctx)=>{
    if(!isCompany(ctx)||!source)throw Error('Connect the company action source first')
    const caseId=text(input,'caseId')
    if(!/^[a-zA-Z0-9_-]{1,100}$/.test(caseId))throw Error('Invalid case ID')
    const response=await source.fetch(new Request('https://actions.invalid/cases/'+caseId,{redirect:'manual'}))
    if(response.status!==200)throw Error('Action source unavailable')
    const payload=object(await response.json())
    const plan=object(payload.plan)
    if(plan.id!==caseId||!Array.isArray(payload.materials)||!Array.isArray(payload.evidence))throw Error('Action source mismatch')
    const plans=book.extra['actions.plans']??=[]
    const previous=plans.find(p=>p.id===caseId)
    if(previous){
      if(previous.partnerId!==plan.partnerId||previous.claimId!==plan.claimId||previous.batchId!==plan.batchId)
        throw Error('Case changed subject')
      if(previous.revision===plan.revision&&JSON.stringify(previous)!==JSON.stringify(plan))throw Error('Plan revision conflict')
      plans[plans.indexOf(previous)]=plan
    }else plans.push(plan)
    function append(group:string,item:Data) {
      const id=text(item,'id')
      const rows=book.extra[group]??=[]
      const prior=rows.find(r=>r.id===id)
      if(!prior)rows.push(item)
      else if(JSON.stringify(item)!==JSON.stringify(prior))throw Error('Conflicting evidence')
      return id
    }
    const current=readPlan(book,caseId)
    for(const material of payload.materials){
      const id=append('actions.materials',object(material))
      if(!current.materialIds.includes(id))throw Error('Unrelated material')
    }
    const {terms}=subjectFor(book,current,ctx.now)
    materialsFor(book,current,terms,ctx.now)
    const evidenceIds=payload.evidence.map(value=>{
      const id=append('actions.evidence',object(value))
      if(readEvidence(book,id,ctx.now).caseId!==caseId)throw Error('Unrelated evidence')
      return id
    })
    return {caseId,revision:current.revision,evidenceIds}
  }
}
