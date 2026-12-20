import { membershipRevision, offerRevision } from '../revision.ts'
import { stale } from './answers.ts'
import { recipient, reconcileAcceptance } from './recipient.ts'
import { feed } from '../actions/feed.ts'
import { ToolRefusal, type Person, type PeopleAdapter, type ToolContext, type ToolDefinition } from '../../modules/agent-door/index.ts'
import { commands as product } from '../commands.ts'
import { writeAuthority } from './authority.ts'
import { AuthorityChanged, Conflict, current, execute } from '../store.ts'
import { scope } from '../access.ts'
import type { Data, Commands } from '../model.ts'
import { describe, facts } from './catalogue.ts'

const descriptions:Record<string,string>={
  'tracking.observe':'Record verified destination, code, click or checkout evidence in data. For a consented click use kind "click", stable id, linkId, mode, occurredAt (UTC), consent true and evidence. For a checkout click use kind "checkout", id, saleId, linkId, linkSource "click", clickedAt, consent true, occurredAt and evidence, then run tracking.inspect.',
  'claim.read_crm':'Owner only. Supply data.claimId for current CRM link or null, status and chronological evidence history. No contact packet.',
  'claim.link_crm':'Owner only. Supply claimId to prepare once qualified or inspect existing status. Record externalRef, matching readBackRef, distinct deliveryEvidence and readBackEvidence, readBackAt (UTC). To withdraw use action "withdraw", expectedRef and reason with claimId. To replace a withdrawn link use action "correct", expectedRef, reason and fresh proof after withdrawal. Verify externally and check claim.read_crm before acting.',
  'claim.record':'Record an evidenced introduction or registration in data. To qualify a recorded enquiry as owner, supply a new event id, claimId, status "qualified", occurredAt (UTC) and evidence.',
  'report.run':'Read clicks, claims, qualified enquiries, sales and adjustments. Supply mode and optional UTC start and end in data. Finance must include its own partnerId. Follow sales[].saleId to claim.explain for credit and source.',
  'report.export':'Export report.run totals and supporting rows as CSV with the same filters and finance scope.',
  'workspace.revision':'Check whether the saved revision changed without reading partner records.',
  'draft.save':'Save an owner-only programme proposal. Supply data.id (stable slug), proposal (text), optional source and assumptions (text) and optional terms (partial flat programme fields). Use a new ID for changes. No publication.',
  'draft.read':'Read a private programme proposal by data.id, including assumptions and terms unresolved at save time. Owner sponsor required.',
}
const partnerTools=new Set(['portal.read_partner_view','claim.record_dispute','claim.explain',
  'commission.explain','partner.read','report.run','report.export'])
const salesIntake=new Set(['claim.draft','claim.record'])
const listed=(names:Set<string>)=>[...names].map(name=>'rattan.'+name).join(', ')
const roleTools=`A partner's agent can use ${listed(partnerTools)}; a sales contact's agent can use ${listed(salesIntake)}.`

export function agentTools(readPerson:(id:string)=>Promise<Person|null>,source?:Fetcher,
                           businessMember?:PeopleAdapter['businessMember']):ToolDefinition[] {
  const sync=feed(source)
  const commands:Commands={...product,'handoff.sync':sync,'partner.record_acceptance':reconcileAcceptance}
  // An assignment can release a dispatch packet. Re-read the installation's
  // current contact permission and restrictions before reserving an attempt.
  commands['handoff.assign']=async(book,data,ctx)=>{
    await sync(book,{caseId:data.caseId},ctx)
    return product['handoff.assign'](book,data,ctx)
  }
  return Object.keys(commands).sort().map((name):ToolDefinition=>{
    const {readOnly,area,classes,clauses}=describe(name)
    const readsOffer=name==='partner.read'||name==='partner.record_acceptance'
    function offerInput(data:Data){
      return readsOffer&&(data.inviteId!==undefined||data.applicationId!==undefined)
        ? {inviteId:data.inviteId,applicationId:data.applicationId} : null
    }
    async function guard(args:Data,ctx:ToolContext) {
      const person=await readPerson(ctx.person.id)
      if (!person?.active||person.id!==ctx.person.id||person.role!==ctx.person.role||person.email!==ctx.person.email) throw new ToolRefusal('forbidden',
        `rattan.${name} did not run: the person this agent acts for is no longer active here, or their role or email changed after this call was admitted.`,
        {next:'Nothing ran, so send the call again with the same idempotency_key; it is decided under the person\'s current access, and the door names the reason if they can no longer act here.'})
      const data={...(args.data??{})} as Data
      const {book,revision}=await current(ctx.db)
      try {
        const now=new Date(ctx.now()).toISOString()
        if(name==='partner.record_acceptance'||person.role!=='owner'&&offerInput(data)){
          const context=recipient(book,data,person.email,ctx.origin,now)
          return {context,data,book,revision}
        }
        const context=scope(book,person.email,person.role==='owner',data.partnerId,ctx.origin,now)
        if(context.role!=='owner'){
          if(salesIntake.has(name)){
            if(context.role!=='sales'||Object.hasOwn(data,'claimId'))throw Error()
          }else if(!partnerTools.has(name))throw Error()
          // A partner or sales write carries the revision string of its own records, never the programme's number.
          if(!readOnly&&typeof args.revision!=='string')throw stale(await membershipRevision(book,context))
          if(['claim.record_dispute','claim.explain','commission.explain'].includes(name))delete data.partnerId
        }
        return {context,data,book,revision}
      } catch(error) {
        if(error instanceof ToolRefusal)throw error
        throw new ToolRefusal('forbidden',`The person this agent acts for has no role here that allows rattan.${name} on these records. Nothing ran.`,
          {next:`${roleTools} Use one of those for your own records; the programme owner does the rest in the app.`})
      }
    }
    const title=name.replace(/[._]/g,' ')
    return {
      name:'rattan.'+name,title,description:descriptions[name]??title+'. Supply the operation fields in data. See the Rattan operating guide for the record format.',
      scope:'rattan:'+area+':'+(readOnly?'read':'manage'),classes,clauses,readOnly,untrusted:true,
      inputSchema:{type:'object',properties:{data:{type:'object'},revision:{anyOf:[{type:'integer',minimum:0},{type:'string',pattern:'^[0-9a-f]{64}$'}]}},required:readOnly?[]:['data','revision'],additionalProperties:false},
      outputSchema:{type:'object'},
      async classify(args,ctx,completed){
        const {book,data,context,revision}=await guard(args,ctx)
        // A claimId-only call is a lookup even though this tool also writes.
        // Never replay an obsolete preparation packet as current material.
        if(completed&&name==='claim.link_crm'&&Object.keys(data).length===1&&args.revision!==revision){
          throw stale(revision)
        }
        if(completed&&context.role==='owner')return structuredClone([...completed])
        return facts(classes,data,book,context)
      },
      async authority(args,ctx) {
        if(!classes.includes('access'))return null
        const {data}=await guard(args,ctx)
        const raw=JSON.stringify(data).toLowerCase()
        if ([ctx.person.email,ctx.person.id,ctx.agent.id].some(id=>raw.includes(JSON.stringify(id.toLowerCase()))))
          throw new ToolRefusal('self_escalation',`rattan.${name} would widen the access of the person this agent acts for, or of this agent. Nothing ran.`)
        return {subject:String(data.id??data.partnerId??'partner'),widens:true}
      },
      summary:args=>({items:[title],target:{id:String((args.data as Data)?.id??'programme')}}),
      async run(args,ctx){
        const {context,data,book,revision}=await guard(args,ctx)
        const source=offerInput(data)
        const scoped=context.role==='owner'?undefined:(snapshot:typeof book)=>
          source?offerRevision(snapshot,source,context):membershipRevision(snapshot,context)
        const visible=scoped?await scoped(book):revision
        if(!readOnly&&args.revision!==visible)throw stale(visible)
        const subject=!readOnly&&ctx.consent?await businessMember?.(ctx.person):null
        const admission=readOnly?undefined:writeAuthority(ctx,subject?.id??null)
        try {
          const outcome=await execute(ctx.db,commands,name,data,context,!readOnly,revision,scoped,admission)
          return {result:JSON.parse(JSON.stringify(outcome))}
        } catch (e) {
          if(e instanceof AuthorityChanged)throw new ToolRefusal('forbidden',
            `This agent's access changed while rattan.${name} ran (a pause, a revoked agent or consent, a changed role or a new policy revision), so nothing was saved.`,
            {next:'Send the call again with the same idempotency_key; the door checks current access and names the reason if it still does not hold.'})
          if(e instanceof Conflict){
            const latest=await current(ctx.db)
            throw stale(scoped?await scoped(latest.book):latest.revision)
          }
          // The owner's agent reads the command's own sentence and can correct the call.
          // A partner's reason stays withheld: it could name another partner's record.
          const reason=context.role==='owner'&&e instanceof Error?e.message:undefined
          throw new ToolRefusal('invalid_arguments',reason?`rattan.${name} refused the data: ${reason}`
            :`rattan.${name} refused the data. The reason is withheld because it could name another partner's record.`,
            {...reason?{reason}:{},next:`Correct data to rattan.${name}'s record format (its description and the operating guide) and send it again with the same idempotency_key.`})
        }
      }
    }
  })
}
