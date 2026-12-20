import { requireCompany } from '../access.ts'
import type { Book, Commands, Context, Data } from '../model.ts'
import { proposal } from './index.ts'
import { examples, termFields, text, unknownFields, type Issue } from './terms.ts'

type Draft = {
  id:string
  proposal:string
  source?:string
  assumptions?:string
  terms:Data
  unresolved:Issue[]
  examples:ReturnType<typeof examples>
  savedBy:string
  savedAt:string
}

const namespace='programme.drafts'
export function programmeDrafts(book:Book):readonly Draft[] {
  return (book.extra[namespace]??[]) as Draft[]
}

function draftId(input:Data,ctx:Context) {
  requireCompany(ctx)
  if(typeof input.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(input.id))throw Error('Invalid draft ID')
  return input.id
}

function save(book:Book,input:Data,ctx:Context) {
  const id=draftId(input,ctx)
  const body=text(input.proposal)
  const raw=input.terms===undefined?{}:input.terms
  if(!body||unknownFields(input,['id','proposal','source','assumptions','terms']).length||
     !raw||typeof raw!=='object'||Array.isArray(raw)||JSON.stringify(input).length>16384)
    throw Error('Invalid proposal')
  const fields=raw as Data
  if(unknownFields(fields,termFields).length)throw Error('Use programme terms only')
  // Keep submitted values, including explicit zeroes. No publication defaults in the draft.
  const terms:Data={}
  for(const name of termFields)if(Object.hasOwn(fields,name)){
    const value=fields[name]
    if(typeof value!=='string'&&typeof value!=='number'&&value!==null)throw Error('Invalid term')
    terms[name]=value
  }
  const source=text(input.source),assumptions=text(input.assumptions)
  if(input.source!==undefined&&!source||input.assumptions!==undefined&&!assumptions)throw Error('Expected text')
  const prior=programmeDrafts(book).find(item=>item.id===id)
  if(prior){
    if(prior.proposal!==body||prior.source!==source||prior.assumptions!==assumptions||
       JSON.stringify(prior.terms)!==JSON.stringify(terms))throw Error('Draft ID already used')
    return {id}
  }
  const check=proposal(book,terms,termFields)
  const draft:Draft={
    id,proposal:body,source,assumptions,terms,unresolved:check.issues,
    examples:check.terms&&!check.issues.length?examples(check.terms):[],
    savedBy:ctx.actor,savedAt:ctx.now,
  }
  const records=book.extra[namespace]??=[]
  records.push(draft)
  return {id}
}

// Admission and execution must select the same single record by ID.
export function selectDraft(book:Book,input:Data,ctx:Context) {
  const id=draftId(input,ctx)
  const matches=programmeDrafts(book).filter(item=>item.id===id)
  if(matches.length!==1||Object.keys(input).length!==1)throw Error('Supply an existing draft ID only')
  return matches
}

export const drafts:Commands={
  'draft.save':save,
  'draft.read':(book,input,ctx)=>structuredClone(selectDraft(book,input,ctx)[0]),
}
