import type { Book, Context } from './model.ts'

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
