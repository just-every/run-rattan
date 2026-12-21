import { commands as membership } from './membership/index.ts'
import type { History } from './payout/ledger.ts'
import type { Book, Context, Data } from './model.ts'

async function token(value:unknown):Promise<string> {
  const bytes=new TextEncoder().encode(JSON.stringify(value))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}

export function cohortReference(fields: unknown[]) {
  return token(['rattan.cohort', ...fields])
}

export function changeReference(fields: unknown[]) {
  return token(['rattan.change', ...fields])
}

// Historical IDs are free text. Keep ordinary references readable, but
// never echo an address, phone number or invitation link used as an ID.
export async function recruitmentReference(id:string) {
  return /^[a-z0-9_][a-z0-9_.-]{0,127}$/i.test(id)&&!/^[-.0-9]{7,}$/.test(id)
    ? id : '~'+await token(['report.recruitment',id])
}

// Pipeline IDs can be entered by sales contacts. Only return short slugs.
// Dotted hosts, paths, telephone numbers and prose stay behind claim access.
async function safeReference(tool: string, id: string) {
  return /^[a-z0-9_][a-z0-9_-]{0,95}$/i.test(id) && !/^[-_0-9]{7,}$/.test(id)
    ? id : '~' + await token([tool, id])
}

export const pipelineReference = (id: string) => safeReference('report.pipeline', id)
export const disputeReference = (id: string) => safeReference('claim.disputes', id)

// An append-only submission has no native ID. Bind its original position
// and subject without hashing the speaker or their free-text evidence.
export async function disputeLink({ index, saleId, claimId, occurredAt }: {
  index: number; saleId: string; claimId: string; occurredAt: string
}) {
  return occurredAt + '/' + await token(['claim.disputes', index, saleId, claimId, occurredAt])
}

// The feed accepts slugs up to 100 characters, but attempt IDs can be arbitrary text.
export async function handoffReference(id: string) {
  return /^[a-z0-9_-]{1,100}$/i.test(id) && !/^[-_0-9]{7,}$/.test(id)
    ? id : '~' + await token(['handoff.cases', id])
}

// Bind the approval summary to the allocation and prior events without
// copying private evidence references into the review queue.
export function payoutRevision(item:History) {
  return token(['payout',item.batch,item.snapshot,item.receipts])
}

// An export includes current holds and fee evidence as well as the preparation.
// Only the time at which the statement was requested changes on approval.
export function exportRevision(item:History,{statementAt,...statement}:Data) {
  return token(['payout.export',item,statement])
}

// The offer form is bound to the recipient and the terms actually on display.
export async function offerRevision(book:Book,source:Data,ctx:Context) {
  const offer=await membership['partner.read'](book,source,ctx)
  return token(['offer',ctx.origin,ctx.actor,source.inviteId??null,source.applicationId??null,offer])
}

export function membershipRevision(book:Book,ctx:Context) {
  const partner=book.partners.find(row=>row.id===ctx.partnerId)
  const claims=book.claims.filter(claim=>claim.partnerId===ctx.partnerId)
  const ids=new Set(claims.map(claim=>claim.id))
  const outcomes=book.decisions.flatMap(decision=>{
    const considered=decision.considered.filter(id=>ids.has(id))
    const credited=decision.claimId&&ids.has(decision.claimId)?decision.claimId:null
    return considered.length||credited?[[decision.saleId,considered,credited]]:[]
  })
  const drafts=(book.extra['claims.drafts']??[]).filter(draft=>draft.partnerId===ctx.partnerId&&draft.actor===ctx.actor)
  const disputes=(book.extra['decision.disputes']??[]).filter(row=>row.partnerId===ctx.partnerId&&row.actor===ctx.actor)
  return token(['membership',ctx.origin,ctx.actor,ctx.role,ctx.partnerId,
    partner?.termsId,partner?.acceptedAt,claims,outcomes,drafts,disputes])
}
