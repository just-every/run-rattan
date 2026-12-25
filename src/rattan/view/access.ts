import { localAddress } from '../membership/records.ts'
import type { Access, SignIn } from '../membership/sign-in.ts'
import { esc, row } from './frame.ts'

const labels:Record<SignIn,string>={active:'Can sign in',invited:'Link not used yet',lapsed:'The link was not used in time',inactive:'Turned off',none:'No access yet'}

/** A partner contact and what the role lets them see, always of their own partner only. */
export const contact=(email:string,role:string)=>row(email,role==='finance'?'finance · sees own earnings and payments':'sales · sees own referrals, no amounts')

const known=(link:string|null)=>link?`<input type="hidden" name="link" value="${esc(link)}">`:''

export function signIn(id:string,access?:Access){
  if(!access)return ''
  const {status,link}=access
  const label=status==='none'?'Give sign-in access':status==='invited'||status==='lapsed'?'Make a new sign-in link':null
  return row('Sign-in',labels[status])+(label?`<form method="post" action="/app/partners/access">
    <input type="hidden" name="inviteId" value="${esc(id)}">${known(link)}${status==='invited'?'<p>A link was already made and may have been mailed. Look at the mail service or ask them first. A new link sends another mail and switches the old one off.</p>':''}<p>Lets this person sign in to read the offer. They see partner records only after they accept. The link works once, for seven days.</p>
    <br><button>${label}</button></form>`:'')
}

/** Fewer than the sign-in links one computer may ask for in a quarter of an hour. */
const together=25

/** One press for every open offer whose person cannot sign in yet and holds no link that still works. */
export function giveTogether(offers:readonly {id:string;name:string;email:string}[],access:ReadonlyMap<string,Access>){
  const waiting=offers.filter(o=>['none','lapsed'].includes(access.get(o.id)?.status??''))
  if(waiting.length<2)return ''
  return `<form method="post" action="/app/partners/access" class="panel"><h3>Give sign-in access together</h3>
    <p>Lets the people you tick sign in to read their offers. They see partner records only after they accept. Each link works once, for seven days.</p>
    ${waiting.slice(0,together).map(o=>`<label><input type="checkbox" name="inviteId" value="${esc(o.id)}" checked> ${esc(o.name)} · ${esc(o.email)}</label>${known(access.get(o.id)!.link)}`).join('')}
    ${waiting.length>together?`<p>These are the first ${together} of ${waiting.length}. The others follow after this press.</p>`:''}<br><button>Give access to everyone ticked</button></form>`
}

const reasons:Record<string,string>={
  invitation_conflict:'This person already has an account here. Reopen Partners to see whether they can sign in.',
  email_not_allowed:'This installation does not allow sign-in from that address.',
  rate_limited:'Too many sign-in links were requested. Wait before trying again.',
}
export const refused=(error:unknown)=>Error(reasons[(error as {code?:string}).code??'']??
  'Sign-in access could not be given. Reopen Partners and try again.')

export type Given={offer:{name:string;email:string};access?:{delivery?:string;inviteUrl?:string;signInUrl?:string};problem?:string}

// The single-use link reaches the owner once, in this private response only.
function outcome({offer,access,problem}:Given,origin:string){
  if(!access)return `<p class="notice">No access given. ${esc(problem)}</p>`
  const address=access.inviteUrl??access.signInUrl
  const link=address&&new URL(address,origin).href
  return link?`<p>Mail is off or could not reach them. Pass this single-use link to ${esc(offer.email)} yourself. It signs in whoever opens it and is shown once.</p>
      <p class="notice">${esc(link)}</p>${localAddress(link)?'<p>This link works only on the computer Rattan runs on. Nobody can open it elsewhere.</p>':''}`
    :access.delivery==='none'?'<p>No mail was sent from this local copy.</p>'
    :`<p>Rattan gave the mail service a sign-in link that opens the offer, for ${esc(offer.email)}. Whether it arrived is not confirmed here. If it does not, look at the mail service before you make another.</p>`
}

export function accessGiven(given:readonly Given[],origin:string){
  const [first]=given,one=given.length===1
  const body=one?outcome(first,origin):given.map(item=>`<h2>${esc(item.offer.name)}</h2>${outcome(item,origin)}`).join('')
  return `<section class="narrow"><h1>Sign-in access for ${one?esc(first.offer.name):given.filter(item=>item.access).length+' of '+given.length+' offers'}</h1>${body}
    <p>Only they can accept the terms.</p><p><a href="/app/partners">Return to Partners</a></p></section>`
}
