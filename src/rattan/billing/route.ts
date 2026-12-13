import { stripeSource, ingestStripeWebhook, verifyStripeWebhook } from './index.ts'
import { current, execute, Conflict } from '../store.ts'
import type { Bindings } from '../../auth.server.ts'

export async function stripe(request:Request,env:Bindings,now:string) {
  const answer=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}})
  if(!env.RATTAN_STRIPE_WEBHOOK)return answer(404)
  if(request.method!=='POST')return answer(405)
  const signature=request.headers.get('Stripe-Signature')
  if(!signature||Number(request.headers.get('Content-Length')??Infinity)>1048576)return answer(400)
  const {sourceId,account,mode,secret}=JSON.parse(env.RATTAN_STRIPE_WEBHOOK)
  const {book,revision}=await current(env.DB)
  const source=stripeSource(book,sourceId)
  if(!source||source.account!==account||source.mode!==mode||source.provider!=='stripe')return answer(409)
  const payload={sourceId,signature,secret,body:new Uint8Array(await request.arrayBuffer()),now}
  const verified=await verifyStripeWebhook(book,payload)
  if(!verified.ok)return answer(400)
  try {
    const {result}=await execute(env.DB,{'stripe.delivery':b=>ingestStripeWebhook(b,payload)},'stripe.delivery',{},
      {actor:'stripe:'+sourceId,role:'owner',origin:env.AUTH_ORIGIN,now},true,revision)
    return answer((result as {ok:boolean}).ok?204:409)
  }catch(error){return answer(error instanceof Conflict?409:500)}
}
