import { CORE_CAPABILITIES } from '../../modules/agent-door/capabilities.mjs'
import type { DiscoveryPrincipal, PeopleAdapter, Person } from '../../modules/agent-door/index.ts'
import { activeMemberships } from '../access.ts'
import { records } from '../membership/records.ts'
import type { Book } from '../model.ts'
import { current } from '../store.ts'
import { companyScope } from './authority.ts'

export const seed='rattan'
export const specialist='partnerships'
export const capabilities=[...CORE_CAPABILITIES,'prompts','events','subscriptions'] as const

export const partnerTools=new Set(['portal.read_partner_view','claim.record_dispute','claim.explain',
  'commission.explain','partner.read','report.run','report.export'])
export const salesIntake=new Set(['claim.draft','claim.record'])
export const financeOnly=new Set(['commission.explain','report.run','report.export'])

export async function eligibleAdmin(book:Book,person:Person,lookup:PeopleAdapter['businessMember']) {
  if(person.role==='owner'||book.partners.some(p=>p.contacts.some(c=>
    c.email.trim().toLowerCase()===person.email.toLowerCase())))return null
  const member=await lookup?.(person)
  return member?.role==='editor'?member:null
}

// Base has already checked the effective primary, exposure and policy classes.
// Re-read the book and signed identity once per listing or subscription poll.
export function visibleTools(db:D1Database,lookup:PeopleAdapter['businessMember']) {
  return async ({person,source,consent,scopes}:DiscoveryPrincipal,names:readonly string[])=>{
    const {book}=await current(db)
    const owner=person.role==='owner'
    const admin=source==='business'&&consent&&await eligibleAdmin(book,person,lookup)
    const address=person.email.toLowerCase()
    const memberships=activeMemberships(book,address,new Date().toISOString())
    const roles=new Set(memberships.map(p=>p.contacts.find(c=>c.email.toLowerCase()===address)?.role))
    const history=records(book)
    const offered=history.some(r=>(r.kind==='invite'||r.kind==='application')&&r.email===address)
    const accepted=history.some(r=>r.kind==='acceptance'&&r.actor===address&&memberships.some(p=>p.id===r.partnerId))
    return names.filter(full=>{
      if(full==='rattan.events.list')return true
      if(full==='rattan.partner.record_acceptance')return accepted
      if(full==='rattan.claim.record_dispute')return !owner&&roles.size>0
      if(owner)return true
      const name=full.slice('rattan.'.length)
      const extra=companyScope(name)
      if(extra&&scopes.includes(extra))return !!admin
      if(name==='partner.read'&&offered)return true
      if(salesIntake.has(name))return roles.has('sales')
      return partnerTools.has(name)&&(financeOnly.has(name)?roles.has('finance'):roles.size>0)
    })
  }
}
