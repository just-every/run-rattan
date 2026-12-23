import { localAddress } from '../membership/records.ts'
import type { SignIn } from '../membership/sign-in.ts'
import { esc, row } from './frame.ts'

const labels:Record<SignIn,string>={active:'Can sign in',invited:'Link not used yet',lapsed:'The link was not used in time',inactive:'Turned off',none:'No access yet'}

/** A partner contact and what the role lets them see, always of their own partner only. */
export const contact=(email:string,role:string)=>row(email,role==='finance'?'finance · sees own earnings and payments':'sales · sees own referrals, no amounts')

export function signIn(id:string,status?:SignIn){
  if(!status)return ''
  const label=status==='none'?'Give sign-in access':status==='invited'||status==='lapsed'?'Make a new sign-in link':null
  return row('Sign-in',labels[status])+(label?`<form method="post" action="/app/partners/access">
    <input type="hidden" name="inviteId" value="${esc(id)}"><p>Lets this person sign in to read the offer. They see partner records only after they accept. The link works once, for seven days.</p>
    <br><button>${label}</button></form>`:'')
}

const reasons:Record<string,string>={
  invitation_conflict:'This person already has an account here. Reopen Partners to see whether they can sign in.',
  email_not_allowed:'This installation does not allow sign-in from that address.',
  rate_limited:'Too many sign-in links were requested. Wait before trying again.',
}
export const refused=(error:unknown)=>Error(reasons[(error as {code?:string}).code??'']??
  'Sign-in access could not be given. Reopen Partners and try again.')

// The single-use link reaches the owner once, in this private response only.
export function accessGiven(offer:{name:string;email:string},access:{delivery?:string;inviteUrl?:string;signInUrl?:string},origin:string){
  const address=access.inviteUrl??access.signInUrl
  const link=address&&new URL(address,origin).href
  const detail=link?`<p>Mail is off or could not reach them. Pass this single-use link to ${esc(offer.email)} yourself. It signs in whoever opens it and is shown once.</p>
      <p class="notice">${esc(link)}</p>${localAddress(link)?'<p>This link works only on the computer Rattan runs on. Nobody can open it elsewhere.</p>':''}`
    :access.delivery==='none'?'<p>No mail was sent from this local copy.</p>'
    :`<p>A sign-in link that opens the offer is on its way to ${esc(offer.email)}.</p>`
  return `<section class="narrow"><h1>Sign-in access for ${esc(offer.name)}</h1>${detail}
    <p>Only they can accept the terms.</p><p><a href="/app/partners">Return to Partners</a></p></section>`
}
