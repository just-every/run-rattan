import { OwnEntry, type Book, type Context, type Data } from './model.ts'

// Only the signed agent guard constructs a delegate for one admitted command.
// A partner context never has company visibility, even with a matching record ID.
export function isCompany(ctx: Context): boolean {
  return ctx.partnerId === undefined && (ctx.role === 'owner' || ctx.role === 'delegate')
}

export function requireCompany(ctx: Context): void {
  if (!isCompany(ctx)) throw new Error('Owner access required without company delegation')
}

const partnerText = 2000
/** What a partner enters stays in the company's book for good and is read with it every time, so each text has a limit. */
export function withinLimit(input: Data, ctx: Context): void {
  if (isCompany(ctx)) return
  for (const [key, text] of Object.entries(input)) if (typeof text === 'string' && text.length > partnerText)
    throw new OwnEntry(`${key} has ${text.length} characters and at most ${partnerText} fit. Shorten it and say where the full text is kept.`)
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
