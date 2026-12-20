import type { Book, Context } from './model.ts'

// Only the signed agent guard constructs a delegate for one admitted command.
// A partner context never has company visibility, even with a matching record ID.
export function isCompany(ctx: Context): boolean {
  return ctx.partnerId === undefined && (ctx.role === 'owner' || ctx.role === 'delegate')
}

export function requireCompany(ctx: Context): void {
  if (!isCompany(ctx)) throw new Error('Owner access required without company delegation')
}

export function scope(book:Book,email:string,owner:boolean,partnerId:unknown,origin:string,now:string):Context {
  if (owner) return {actor:email,role:'owner',origin,now}
  const partner=book.partners.find(p=>p.id===partnerId)
  const contact=partner?.contacts.find(c=>c.email.toLowerCase()===email.toLowerCase())
  if (!partner||!contact||partner.endedAt&&partner.endedAt<=now) throw Error('Partner access required')
  return {actor:email,role:contact.role,partnerId:partner.id,origin,now}
}

export function activeMemberships(book:Book,email:string,now:string){
  return book.partners.filter(partner=>(!partner.endedAt||partner.endedAt>now)&&
    partner.contacts.some(contact=>contact.email.toLowerCase()===email.toLowerCase()))
}
