import { reportContext } from './report/withheld.ts'
import { membershipRevision, offerRevision } from './revision.ts'
import { partners, programme, payouts } from './view/management.ts'
import { download, reports } from './view/reports.ts'
import { openInvite, signInStatus } from './membership/sign-in.ts'
import { records } from './membership/records.ts'
import { OwnEntry } from './model.ts'
import { accessGiven, refused } from './view/access.ts'
import { draftView } from './view/drafts.ts'
import { guide } from './view/guide.ts'
import { stripe } from './billing/route.ts'
import { invite } from './view/invite.ts'
import { type Bindings, operatorAuth } from '../auth.server.ts'
import { createBusinessSettings } from '../modules/business-settings/index.ts'
import branding from '../branding.json' with { type: 'json' }
import { agentResponse } from './agent/index.ts'
import { scope, activeMemberships } from './access.ts'
import { current, execute, Conflict } from './store.ts'
import { commands } from './commands.ts'
import { shadow } from './shadow.ts'
import { resolve } from './tracking/index.ts'
import { frame, esc } from './view/frame.ts'
import { home } from './view/home.ts'
import { form } from './view/import.ts'

const redirect=(location:string)=>new Response(null,{status:303,headers:{Location:location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
const deny=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}})

export async function rattan(request:Request,env:Bindings) {
  const url=new URL(request.url),path=url.pathname
  const invitation=path==='/partner/invitations'
  if(!invitation&&path!=='/docs/agents'&&path!=='/app'&&!path.startsWith('/app/')&&!path.startsWith('/r/')&&
     path!=='/api/rattan/stripe'&&path!=='/api/rer/business-settings')return agentResponse(request,env)
  const business=createBusinessSettings({db:env.DB,trust:env.RER_BUSINESS_TRUST,
    business:{settings:1,values:['display_name'],team:{roles:{admin:'member',member:'member'}}},
    team:operatorAuth(env).businessTeam})
  if(path==='/api/rer/business-settings')return business.handle(request)
  if(url.origin!==env.AUTH_ORIGIN)return deny(403)
  const now=new Date().toISOString()
  if(path==='/api/rattan/stripe')return stripe(request,env,now)
  if(path.startsWith('/r/')){
    if(request.method!=='GET')return deny(405)
    const {book}=await current(env.DB)
    try{return redirect(resolve(book,decodeURIComponent(path.slice(3)),now))}catch{return deny(404)}
  }
  const session=await operatorAuth(env).getSession(request)
  if(!session)return redirect('/signin?'+new URLSearchParams({returnTo:path+url.search}))
  if(session.operator.status!=='active')return deny(403)
  const {email,role}=session.operator
  const owner=role==='owner'
  const snapshot=await current(env.DB)
  const {book,revision}=snapshot
  const brand=(await business.publicBrand()).displayName??branding.name
  const offerId=Object.fromEntries(['inviteId','applicationId'].filter(key=>url.searchParams.has(key))
    .map(key=>[key,url.searchParams.get(key)]))
  const recipient={actor:email,origin:url.origin,now,role:'sales' as const}
  if(request.method==='GET'){
    if(['/app/partners','/app/programme','/app/payouts','/app/reports','/app/report.csv'].includes(path)){
      if(!owner)return deny(403)
      const ctx=scope(book,email,true,undefined,url.origin,now)
      if(path==='/app/partners'){
        const access=new Map(await Promise.all(records(book).flatMap(o=>o.kind==='invite'&&openInvite(book,o.id,now)
          ?[signInStatus(env.DB,o.email,now).then(status=>[o.id,status] as const)]:[])))
        return frame(brand,partners(book,ctx,access),true,200,'Partners')
      }
      if(path==='/app/programme')return frame(brand,programme(book,url.searchParams),true,200,'Programme')
      if(path==='/app/payouts')return frame(brand,payouts(book,ctx,url.searchParams),true,200,'Payouts')
      try{
        const context=await reportContext(env.DB,revision,book,ctx)
        if(path==='/app/report.csv')return download(book,context,url.searchParams)
        return frame(brand,reports(book,context,url.searchParams),true,200,'Reports')
      }catch{
        return frame(brand,'<h1>Check the report filters</h1><a href="/app/reports">Return to Reports</a>',true,400,'Reports')
      }
    }
    if(path==='/app/drafts')return owner?frame(brand,draftView(book),true,200,'Programme drafts'):deny(403)
    if(path==='/docs/agents')return owner?guide(brand):deny(403)
    if(invitation){
      try{
        const offer=await commands['partner.read'](book,offerId,recipient)
        return frame(brand,invite(offer as Parameters<typeof invite>[0],await offerRevision(book,offerId,recipient)),false)
      }catch{return deny(404)}
    }
    if(path==='/app/import')return owner?frame(brand,form(revision),true,200,'Shadow close'):deny(403)
    if(path!=='/app')return deny(404)
    const partner=url.searchParams.get('partner')??activeMemberships(book,email,now)[0]?.id
    try{
      const ctx=scope(book,email,owner,partner,url.origin,now)
      const visible=owner?revision:await membershipRevision(book,ctx)
      const context=owner?await reportContext(env.DB,revision,book,ctx):ctx
      return frame(brand,home(book,context,url,visible),owner,200,owner&&!book.partners.length?'Statements':undefined)
    }
    catch{return deny(403)}
  }
  if(request.method!=='POST')return deny(405)
  if(request.headers.get('Origin')!==url.origin)return deny(403)
  if(!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded'))return deny(415)
  if(Number(request.headers.get('Content-Length')??Infinity)>16384)return deny(413)
  const {revision:version,...input}=Object.fromEntries(new URLSearchParams(await request.text()))
  try{
    if(invitation){
      if(version!==await offerRevision(book,offerId,recipient))throw new Conflict('The offer changed. Reopen it before continuing.')
      const {result}=await execute(env.DB,commands,'partner.record_acceptance',{...offerId,termsId:input.termsId,
        evidence:'native-session:'+session.operator.id+':'+now},recipient,true,snapshot)
      return redirect('/app?'+new URLSearchParams({partner:(result as {partnerId:string}).partnerId}))
    }
    if(path==='/app/partners/access'){
      if(!owner)return deny(403)
      const offer=openInvite(book,input.inviteId,now)
      if(!offer)throw new Conflict('This offer is no longer open. Reopen Partners before continuing.')
      // The native invitation would renew a cancelled account. Access that was turned off stays off here.
      const status=await signInStatus(env.DB,offer.email,now)
      if(status==='active'||status==='inactive')throw new Conflict(status==='active'
        ?'This person can already sign in. Reopen Partners before continuing.'
        :'Sign-in is turned off for this person. An offer cannot turn it back on.')
      // The native invitation checks the owner's own session, limits and address rules.
      const access=await operatorAuth(env).invite(request,{email:offer.email,displayName:offer.name,
        returnTo:'/partner/invitations?'+new URLSearchParams({inviteId:offer.id})}).catch(error=>{throw refused(error)})
      return frame(brand,accessGiven(offer,access,url.origin),true,200,'Partners')
    }
    const ctx=scope(book,email,owner,input.partnerId,url.origin,now)
    if(path==='/app/import'&&owner){
      if(version!==String(revision))throw new Conflict('The statement changed. Reopen it before continuing.')
      const {result,revision:after}=await execute(env.DB,{shadow},'shadow',input,ctx,true,snapshot)
      return redirect('/app?mode=shadow&partner='+encodeURIComponent((result as {partnerId:string}).partnerId)+(after===revision?'&unchanged='+revision:''))
    }
    if(path==='/app/dispute'){
      const claim=book.claims.find(c=>c.id===input.claimId&&c.partnerId===input.partnerId)
      if(!claim)return deny(404)
      if(owner||!book.decisions.some(d=>d.saleId===input.saleId&&d.considered.includes(claim.id)))return deny(403)
      if(version!==await membershipRevision(book,ctx))throw new Conflict('The statement changed. Reopen it before continuing.')
      await execute(env.DB,commands,'claim.record_dispute',{claimId:claim.id,saleId:input.saleId,evidence:input.evidence},ctx,true,snapshot)
      return frame(brand,'<h1>Dispute recorded</h1><p>The evidence stays with the original claim.</p><a href="/app">Return to statements</a>',owner)
    }
    return deny(404)
  }catch(error){
    const message=error instanceof OwnEntry||owner&&error instanceof Error?error.message:'The supplied evidence could not be recorded.'
    return frame(brand,`<h1>Check the evidence</h1><p class="note">${esc(message)}</p><a href="/app">Return to statements</a>`,owner,error instanceof Conflict?409:400)
  }
}
