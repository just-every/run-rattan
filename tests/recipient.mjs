import { createOperatorAuth } from '../src/modules/operator-auth/index.mjs'
import { origin } from './close.mjs'

// Disposable Business roster and a verified test issuer at the identity boundary.
// Base creates each native session. No invitation email or provider is involved.
export async function member({env},id) {
  const email=id+'@example.test'
  const issuer='https://identity.example.test'
  await env.DB.prepare('INSERT INTO oa_operators(id,email,display_name,role,status,version,created_at) VALUES(?,?,?,?,?,?,?)')
    .bind(id,email,id,'member','active',1,Date.now()).run()
  await env.DB.prepare('INSERT INTO bs_team(email,operator_id,invite,state,business_id,business_role) VALUES(?,?,?,?,?,?)')
    .bind(email,id,0,'active',id,'member').run()
  await env.DB.prepare('UPDATE oa_auth_settings SET idp_sign_in=1').run()
  const auth=createOperatorAuth({db:env.DB,clientIp:()=> '192.0.2.2',config:{
    origin,OWNER_EMAIL:env.OWNER_EMAIL,SESSION_SECRET:env.SESSION_SECRET,MAIL_FROM:env.MAIL_FROM,
    externalIssuers:[issuer],
  }})
  const session=await auth.admitVerifiedIdentity(new Request(origin+'/auth/callback',{method:'POST',headers:{origin}}),
    {issuer,subject:id,email,emailVerified:true,emailVerifiedAt:Date.now()})
  return {cookie:session.cookie.split(';')[0],token:{sub:id,email,act:{sub:'agent-'+id,name:id,specialist:'partnerships'}}}
}

export async function prepareOffer(state, terms = {}, invite = state.tool) {
  const {tool}=state
  const offer={id:'offer-au',name:'Stella Media',email:'stella@example.test',role:'sales',
    partnerId:'stella-media',termsId:'terms-v1',expiresAt:new Date(Date.now()+86400000).toISOString()}
  const programme={id:offer.termsId,programme:'Agency partners',track:'agency',offering:'Annual',
    effectiveAt:'2026-01-01',windowDays:90,holdDays:14,renewalDays:365,rateBps:2000,bounty:0,minimum:5000,
    disclosure:'Our agency may earn a commission.',precedence:'introduction',bountyRefund:'full',
    eligibleCustomers:'new',qualification:'paid-sale',payoutSchedule:'monthly',adjustmentRule:'carry-forward',
    promotion:'Use the published product facts.',...terms}
  const publish=await tool('programme.publish',{data:programme,revision:0,idempotency_key:'programme'})
  const draft=await invite('partner.invite',{data:offer,revision:publish.structuredContent.revision,idempotency_key:'offer'})
  return {revision:draft.structuredContent.revision,url:draft.structuredContent.result.delivery.url,offer,programme}
}

export async function offerFormRevision({request},cookie,address) {
  const html=await (await request(new Request(new URL(address,origin),{headers:{cookie}}))).text()
  const revision=html.match(/name="revision" value="([^"]+)"/)?.[1]
  if(!revision)throw Error('The offer does not have an acceptance form')
  return revision
}
