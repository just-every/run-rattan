import { cohortProof, cohortTarget } from './cohort-proof.ts'
import { admitPage, paidReport } from './cohort-allowance.ts'
import { cohortBinding } from './report-page.ts'
import { checkCohortInput, cohortPage } from '../report/cohort-page.ts'
import { selectDraft } from '../programme/drafts.ts'
import { exportEvidence } from '../payout/index.ts'
import { exportStatement, receiptEvidence } from '../settlement.ts'
import { exportRevision, membershipRevision, offerRevision, payoutRevision } from '../revision.ts'
import { changeSelector, changeUri } from './changes.ts'
import { recipientSignIn } from '../membership/sign-in.ts'
import { maybeSent, stale, stoppedBefore } from './answers.ts'
import { ended, heldCall, judge, type Verdict } from './held.ts'
import { refusedData, wasAsked } from './refusal.ts'
import { partnerRequestWords, requestWords } from './request/index.ts'
import { amountMeans, type Asked } from './request/words.ts'
import { titles } from './titles.ts'
import { recipient, reconcileAcceptance } from './recipient.ts'
import { pipelineRead } from './pipeline.ts'
import { recruitmentRead } from './recruitment.ts'
import { disputeRead } from './disputes.ts'
import { listDisputes } from '../decision/disputes.ts'
import { caseRead } from './cases.ts'
import { listCases } from '../actions/cases.ts'
import { attemptState } from '../actions/index.ts'
import { deliveryHistory } from '../membership/index.ts'
import { feed } from '../actions/feed.ts'
import { HELD_ARGUMENT_BYTES } from '../../modules/agent-door/held-payload.ts'
import { ToolRefusal, type ClassAndFacts, type Person, type PeopleAdapter, type ToolContext, type ToolDefinition } from '../../modules/agent-door/index.ts'
import { withMoneyDisplay, type MoneyDisplay } from '../../modules/agent-door/page-words.ts'
import { commands as product } from '../commands.ts'
import { eligibleAdmin, partnerTools, salesIntake } from './discovery.ts'
import { companyScope, writeAuthority } from './authority.ts'
import { type Admission, AuthorityChanged, Conflict, Unconfirmed, current, execute, payoutPreparation, programmeDigest } from '../store.ts'
import { isCompany, scope } from '../access.ts'
import { Closed, type Book, type Context, type Data, type Commands } from '../model.ts'
import { describe, facts, rosterMeasure } from './catalogue.ts'
import { checkFields, dataSchema } from './fields.ts'
import { descriptions as moving } from '../migration/guide.ts'

// Saved USD policy facts use cents, whether they measure exposure, a verified
// batch or a privacy zero. Keep this list independent of today's classes.
// Earlier acceptances carried commitment and earlier exports carried money.
// Only the inspection summary stores a separate amount, already in dollars.
const cents={USD:'minor'} as const
const displayUnits:Record<string,MoneyDisplay|undefined>={
  'programme.publish':{money:cents,commitment:cents},
  'partner.set_membership':{commitment:cents},
  'partner.record_acceptance':{commitment:cents},
  'tracking.inspect':{money:cents},
  'claim.record':{commitment:cents},
  'claim.resolve':{money:cents},
  'source.reconcile':{money:cents},
  'commission.reconcile':{money:cents},
  'payout.prepare':{money:cents},
  'payout.export':{money:cents,summary:{USD:'major'}},
  'payout.record_receipts':{money:cents},
  'migration.apply':{money:cents},
  'migration.activate':{money:cents},
  'handoff.assign':{commitment:cents},
}

const pageReads=new Map([caseRead,disputeRead,pipelineRead,recruitmentRead].map(read=>[read.tool,read]))

const descriptions:Record<string,string>={
  ...moving,
  'portal.publish_material':'Publish what partners read on their page, in data. kind "settings" sets the page itself with version (your own label), brandName, disputeEmail, optional logoUrl and statementSharing: "summary" shows each entry with its date and amount, "detail" adds the sale ID, the basis and the reason. No setting shows the customer. kind "asset" needs id, version, title, source and url (HTTPS), "product_fact" text and supported (true or false) in place of url, and "disclosure" text. partnerId or termsId narrows who reads it. To replace an entry supply expectedVersion, the version it has now. Check it first with portal.preview.',
  'portal.preview':'Check a publication before partners read it. Takes the same data as portal.publish_material and changes nothing. To see a partner’s own page use portal.read_partner_view.',
  'portal.read_partner_view':'See what a partner contact sees. The company supplies data.partnerId and role (sales or finance). In links, url is only the destination. To recover the address the partner shares, repeat tracking.issue with its original fields and read href.',
  'tracking.issue':'Issue a partner’s referral link with data.partnerId, url, future expiresAt (UTC) and your own requestId. First record that exact HTTPS url with tracking.observe kind "destination". Give the partner result.href, never result.url. The redirect adds nothing to the destination, so use a url your site can recognise for each partner (such as your own query value) or map a checkout code.',
  'tracking.map_code':'Map a checkout code to an issued link with data.id (the link ID) and code. First record the code with tracking.observe kind "code". The code shares the link’s expiry.',
  'tracking.inspect':'Match data.saleId to its recorded checkout and record the claim it gives. This is a write. For 1 to 100 sales in one approval send only data.saleIds. The answer has each outcome in sales and each sale it left out, with the reason, in refused. Record the collection with source.reconcile, then the checkout with tracking.observe, before this. On status "attributed" run claim.resolve and commission.reconcile, in that order. No credit or reward is posted here.',
  'tracking.observe':'Record verified destination, code, click or checkout evidence in data. For a product page use kind "destination", url (HTTPS) and evidence. For a checkout code use kind "code", code and evidence. For a consented click use kind "click", stable id, linkId, mode, occurredAt (UTC), consent true and evidence. For a checkout click use kind "checkout", id, saleId, linkId, linkSource "click", clickedAt, consent true, occurredAt and evidence, then run tracking.inspect. For a code used at checkout supply code. If the buyer also came by a link, send code and the link fields in the same record, because the terms decide which of the two earns. If you recorded only one of them, observe the sale again with the other and the same occurredAt, then run tracking.inspect, claim.resolve and commission.reconcile again. For a link reference your checkout itself verified use linkSource "checkout" without clickedAt. A link nobody issued is refused and nothing is recorded, a code beside it neither. If a recorded code or link is wrong, send the whole right checkout with the same saleId and occurredAt and a reason, then run the same three again. alreadyInPayouts names what was already listed for payment.',
  'claim.read_crm':'Company access. Supply data.claimId for current CRM link or null, status and chronological evidence history. No contact packet.',
  'claim.link_crm':'Company access. Supply claimId to prepare once qualified or inspect existing status. Record externalRef, matching readBackRef, distinct deliveryEvidence and readBackEvidence, readBackAt (UTC). To withdraw use action "withdraw", expectedRef and reason with claimId. To replace a withdrawn link use action "correct", expectedRef, reason and fresh proof after withdrawal. The host must independently verify the account, offering and upstream identity. Read claim.read_crm before acting and after each write. A replay is historical.',
  'claim.draft':'Prepare an account-only claim in data with id, partnerId, actor (verified sales contact email), customer, offering, kind (introduction or registration) and optional occurredAt (UTC). A draft sends nothing and establishes no credit.',
  'claim.record':'Record prior evidence of a named introduction under agency terms in data with id, partnerId, actor (e-mail of the partner’s contact who introduced the customer; a partner’s own agent needs a sales contact), customer, offering, kind (introduction or registration), occurredAt (UTC) and evidence. The sponsor is recorded separately. A partner’s own entry counts from when it is entered. The company can record an earlier introduction it holds evidence for. Omit contact details for account-only claims. To qualify a recorded enquiry with company access, supply a new event id, claimId, status "qualified", occurredAt (UTC) and evidence. Status "declined" alone leaves credit unchanged. To refuse credit for a partner’s own business or a customer the company was already selling to, send status "declined" with exclusion ("self_referral" or "existing_opportunity") and since (UTC, when that began, at or before the claim). To undo it, send status "acknowledged" with reinstates set to that event id. After either, run claim.resolve for every sale to that customer for the offering, renewals included, then commission.reconcile.',
  'claim.resolve':'Apply the rule to data.saleId and record who earns credit. For 1 to 100 sales in one approval send only data.saleIds. The answer has each outcome in sales and each sale it left out, with the reason, in refused. Record an introduction (claim.record) or inspect the checkout (tracking.inspect) first. Without a claim the decision withholds credit. nearClaims lists claims that write the same customer or offering another way, so check them before anybody is paid. To correct the first sale include claimId and evidenceId, both the ID of the claim that should earn it. Reconcile commissions after a change.',
  'claim.record_dispute':'A partner submits its own evidence with data.partnerId, saleId, claimId and evidence (at most 2,000 characters), using its membership revision.',
  'claim.explain':'Inspect a decision by data.saleId. Company access includes disputes and competing claims. A company may instead pass only data.disputeRef from rattan.claim.disputes. Partners include their own partnerId.',
  'commission.explain':'Trace the basis and adjustments by data.saleId or lineId. Partner finance supplies its own partnerId and lineId.',
  'partner.invite':'Prepare an agreed offer with data.id, partnerId, name, email, role (sales or finance), termsId and future expiresAt (UTC). Finance sees earnings and statements. Sales submits referrals. A partner who is already here and accepts new terms keeps its links, codes and customers, and only customers who come after that earn under the new terms. Preparation sends nothing. Read recipientSignIn beside the result before delivering, because the offer opens only for a recipient who can sign in. Never deliver a link that comes with a warning. Before you send, record the same id with deliveryStatus unknown and evidence naming the channel, so that nobody else sends it too. Send once, then record sent or failed. If the outcome or its saving is unclear, it may have been sent: do not send again, read partner.read and the sending service, and tell the owner. To take back an offer nobody accepted send only id, withdraw true and evidence. Respect delivery restrictions.',
  'partner.set_membership':'To import an existing agreement supply data.id, name, termsId, acceptedAt (UTC), evidence and contacts (email and role sales or finance). For a partner that is already here, id, contacts and evidence are enough. This changes partner access. Never use an invitation or draft as acceptance evidence. When the agreement moves a partner to another level supply only id, termsId (the new level), changedAt (UTC) and evidence. Payments from then on earn the new rate, also from customers the partner already has. If only new customers should earn it, use partner.invite with the new termsId instead. Then run commission.reconcile. When a partner leaves supply only id, endedAt (UTC, once that time has passed) and evidence. Later payments of customers who first paid before that day still earn for it, as its terms say. A customer it introduced who had not paid by then earns it nothing. If your agreement ends that too, add laterPayments "none": payments from endedAt on then earn it nothing, and what is already posted stays owed. For a partner who already left, send its same endedAt with laterPayments, and "earn" to undo it. Then run commission.reconcile. To judge an application instead supply applicationId, formId, partnerId, name, email, role, termsId, outcome (pending, approved or declined), evidence, and identityEvidence to approve. Approval gives no membership. Follow it with partner.invite using the same fields and applicationId.',
  'partner.read':'Inspect by data.partnerId, inviteId or applicationId. Company access includes acceptance evidence.',
  'partner.record_acceptance':'Retrieve your own native assent receipt by data.inviteId or applicationId and termsId. Only the named recipient can assent in person.',
  'programme.read':'Read published terms by data.id or list versions to find the agreed termsId for a partner.',
  'programme.publish':'Owner sponsor required. Publish only terms already agreed by the owner.',
  'source.reconcile':'Record verified collection or reversal evidence in data.facts. A sale needs id, saleId, kind "sale", customer, offering, occurredAt (UTC), mode, cents and evidence. Its id equals its saleId, and customer and offering match the claim and the terms exactly. ' +
    'Use the billing tool’s payment id as id, the same one every time, never its invoice id as well. cents is the money collected for that offering without tax. A failed or unpaid charge is not a sale. ' +
    'Use the programme’s offering, not the billing plan name. An upgrade or renewal payment is a new sale with its own id. A refund has its own id, the saleId of the payment it returns, that sale’s customer, offering and mode, kind "refund" and cents without tax. ' +
    'Read notices in the result. They are information and block nothing. To fix an amount recorded in error send data.corrections with id, cents, reason and evidence. Only the amount of a record made here can be corrected. 0 cents withdraws the record. Never use a correction for a real refund. ' +
    'No charge is made. Then resolve credit with claim.resolve for every sale, renewals included, and run commission.reconcile.',
  'source.inspect':'Match recorded billing evidence to the billing tool. Optional from (inclusive) and to (exclusive) in UTC, sourceId, offset and limit (default 50, at most 200). totals counts and adds the accepted sales, refunds and disputes in the period by mode, in USD cents without tax, credited to a partner or not. mappedReceipts lists each record with any corrections. Compare each payment id with the billing tool, because a total cannot name a missing one. Check discrepancies. possibleDuplicates names payments that may have arrived both by hand and from the billing source.',
  'source.configure':'Name a billing source. For payments you carry yourself use provider "mapped", sourceId and mode, or omit this step and call source.reconcile without sourceId. For direct Stripe intake use provider "stripe", sourceId, account, endpoint, mode and prices.',
  'commission.preview':'Preview entries and issues for data.saleId or omit it for the whole programme. alsoClaimed names every other partner who claims one of these sales and why they do not earn it.',
  'commission.reconcile':'Post commission entries under existing terms with empty data. Run claim.resolve for the sale first. If issues name a sale to resolve, run claim.resolve for it and reconcile again. If issues name a refund or dispute that is not counted, follow its reason first, because that partner’s payout waits for it. notices name sales that may be one payment recorded twice. They block nothing. Read back the resulting balances. An entry stays held until maturesAt. This makes no payment.',
  'payout.prepare':'Stage a statement with data.id, partnerId, mode and cutoff (UTC, not in the future). Entries in withheld carry the hold that stops them, such as immature or below-minimum. undecided names payments that point to this partner and are not in the sum, because nobody settled who earns them. Run claim.resolve and commission.reconcile for them first, or tell the owner that they are left out. If another partner claims a sale in it, alsoClaimed names them and why they do not earn it. notices name sales in it that may be one payment recorded twice. Tell the owner about both before anybody pays. If the money already left another way, such as a last bank transfer to a partner who has gone, add paid {cents, evidence, occurredAt} and leave out cutoff. That records the payment in the same step, also for commission that is immature or below-minimum, and for a balance the move left at the old tool. No transfer is made or authorised.',
  'payout.export':'Privately inspect one sensitive payout statement with only data.id, the current revision and a fresh idempotency_key. Requires separate company permission to inspect. Check mode, holds and prior receipts. No delivery, payment approval, transfer or change to paid status.',
  'payout.record_receipts':'Record an observed external outcome with data.id, batchId, status, cents, evidence and occurredAt (UTC). Use incremental USD cents for settled events. If the bank sends a settled transfer back, record status "returned" with that transfer’s same evidence, its whole settled amount and returnEvidence, the bank’s own line for the return. The same batch then owes it again. If money went out before you prepared its statement, prepare it with a cutoff no later than the transfer and record the real date. Policy measures the prepared batch even for partial evidence. This updates the ledger only. If the outcome or its saving is unclear, the money may have left: do not pay again, read the batch and ask finance, and tell the owner.',
  'report.run':'Read clicks, claims, qualified enquiries, sales and adjustments. Supply mode and optional UTC start and end in data. Add outcomesThrough on or after end with both dates for a named referral cohort by programme, offering and partner. Trace first payments, renewals and refunds by saleId in commission.explain (company). Finance must include its own partnerId. ' +
    'Company only: add data.cohortPage {} with fixed past outcomesThrough for whole-cohort totals, coverage counts and paged details. ' +
    'Use cohortPage.limit (default 50, max 100) and nextOffset as cohortPage.offset with identical filters and top-level revision until null. Restart on change. The first page counts the full roster. Copy each continuation into cohortPage.continuation with unchanged limit and reader to count no additional partners that UTC day under the same policy. Withhold figures on partial reads. Feed completeness is unknown.',
  'report.export':'Export report.run totals and supporting rows as CSV with the same filters and finance scope. Omit cohortPage.',
  'workspace.read':'List programme, partner, sale and batch IDs with the current company revision. To find sales by checkout code, compare sales[].code, which is there when the checkout recorded one.',
  'workspace.revision':'Check whether the saved revision changed without reading partner records.',
  'draft.save':'Save a private company programme proposal. Supply data.id (stable slug), proposal (text), optional source and assumptions (text) and optional terms (partial flat programme fields). Use a new ID for changes. No publication.',
  'draft.read':'Read one private programme proposal using only data.id, including assumptions and terms unresolved at save time. Each fresh read counts as one sensitive record.',
}
const listed=(names:Set<string>)=>[...names].map(name=>'rattan.'+name).join(', ')
const roleTools=`Business currently signs only for the owner. With separate signed sponsors, a partner's agent can use ${listed(partnerTools)}. A sales contact's agent can use ${listed(salesIntake)}.`

export function agentTools(readPerson:(id:string)=>Promise<Person|null>,source?:Fetcher,
                           businessMember?:PeopleAdapter['businessMember']):ToolDefinition[] {
  const sync=feed(source)
  const commands:Commands={...product,'claim.disputes':listDisputes,
    'handoff.cases':listCases,'handoff.sync':sync,'partner.record_acceptance':reconcileAcceptance}
  // An assignment can release a dispatch packet. Re-read the installation's
  // current contact permission and restrictions before reserving an attempt.
  commands['handoff.assign']=async(book,data,ctx)=>{
    await sync(book,{caseId:data.caseId},ctx)
    return product['handoff.assign'](book,data,ctx)
  }
  // The door passes the same arguments from classification through execution.
  // Keep concurrent calls separate, even when they share a batch or retry key.
  const payoutBooks=new WeakMap<Data,{digest:string;asked:NonNullable<Asked['payout']>;preparation?:Admission}>()
  const asked=new WeakMap<Data,Asked&{revision:number}>()
  const verdicts=new WeakMap<Data,{saved:string|null;verdict:Verdict}>()
  return Object.keys(commands).sort().map((name):ToolDefinition=>{
    const {readOnly,area,classes,clauses}=describe(name)
    const delegation=companyScope(name)
    const exporting=name==='payout.export'
    const paged=pageReads.get('rattan.'+name)
    const projection=(args:Data)=>name==='report.run'&&Object.hasOwn(args.data??{},'cohortPage')
    const requiresPayoutEvidence=exporting||name==='payout.record_receipts'
    // A prior manage grant may have relied on a sending or money veto.
    const primary=exporting?'rattan:payout:inspect'
      :paged?paged.scope
      :'rattan:'+area+':'+(readOnly?'read':'manage')
    const readsOffer=name==='partner.read'||name==='partner.record_acceptance'
    function offerInput(data:Data){
      return readsOffer&&(data.inviteId!==undefined||data.applicationId!==undefined)
        ? {inviteId:data.inviteId,applicationId:data.applicationId} : null
    }
    /** A partner's revision covers its own records only, so changes to other partners neither show nor stop its call. */
    function partnerRevision(context:Context,data:Data){
      if(isCompany(context))return
      const source=offerInput(data)
      return (book:Book)=>source?offerRevision(book,source,context):membershipRevision(book,context)
    }
    const visibleRevision=async({context,data,book,revision}:{context:Context;data:Data;book:Book;revision:number})=>
      await partnerRevision(context,data)?.(book)??revision
    async function authorize(args:Data,ctx:ToolContext) {
      const person=await readPerson(ctx.person.id)
      if (!person?.active||person.id!==ctx.person.id||person.role!==ctx.person.role||person.email!==ctx.person.email) throw new ToolRefusal('forbidden',
        `rattan.${name} did not run: the person this agent acts for is no longer active here, or their role or email changed after this call was admitted.`,
        {next:'Nothing ran, so send the call again with the same idempotency_key; it is decided under the person\'s current access, and the door names the reason if they can no longer act here.'})
      const data={...(args.data??{})} as Data
      const snapshot=await current(ctx.db)
      const {book,revision}=snapshot
      const admin=delegation&&ctx.door==='mcp'&&ctx.consent
        ?await eligibleAdmin(book,person,businessMember):null
      try {
        const now=new Date(ctx.now()).toISOString()
        if((paged?.revisionBound||projection(args))&&(ctx.door!=='mcp'||!ctx.consent))throw Error()
        if(person.role!=='owner'&&delegation&&ctx.scopes.includes(delegation)){
          if(!admin)throw Error()
          const context={actor:person.email,role:'delegate' as const,origin:ctx.origin,now}
          return {context,data,book,revision,snapshot,delegate:admin.id}
        }
        if(name==='partner.record_acceptance'||person.role!=='owner'&&offerInput(data)){
          const context=recipient(book,data,person.email,ctx.origin,now)
          return {context,data,book,revision,snapshot}
        }
        const context=scope(book,person.email,person.role==='owner',data.partnerId,ctx.origin,now)
        if(!isCompany(context)){
          if(projection(args))throw Error()
          if(name==='claim.explain'&&Object.hasOwn(data,'disputeRef'))throw Error()
          if(salesIntake.has(name)){
            if(context.role!=='sales'||Object.hasOwn(data,'claimId'))throw Error()
          }else if(!partnerTools.has(name))throw Error()
          // A partner or sales write carries the revision string of its own records, never the programme's number.
          if(!readOnly&&typeof args.revision!=='string')throw stale(await membershipRevision(book,context))
          if(['claim.record_dispute','claim.explain','commission.explain'].includes(name))delete data.partnerId
        }
        return {context,data,book,revision,snapshot}
      } catch(error) {
        if(error instanceof ToolRefusal)throw error
        let next='Check the required role in the operating guide.'
        if(delegation&&person.role!=='owner'){
          next=admin&&!ctx.scopes.includes(delegation)
            ?'For this separately signed roster admin only, request one fresh bearer containing both authorised scopes, '+primary+' and '+delegation+'. The extra scope alone fails.'
            :'Check the signed identity and current role. Extra scopes cannot establish eligibility. Do not request broader access or select another sponsor.'
        }
        throw new ToolRefusal('forbidden',`The sponsor’s role and current grants do not allow rattan.${name} on these records. Nothing ran.`,
          {...(delegation?{rattan_company_scopes:{['rattan.'+name]:[primary,delegation]}}:{}),
            next:`${roleTools} Use only your own records. ${next}`})
      }
    }
    async function guard(args:Data,ctx:ToolContext) {
      const access=await authorize(args,ctx)
      if(isCompany(access.context)&&(name==='draft.read'||name==='partner.read')){
        access.data=await changeSelector(name,access.data,ctx,businessMember,access.book)
      }
      return access
    }
    const title=titles[name]
    type Access=Awaited<ReturnType<typeof guard>>
    /** The statement a receipt or an inspection concerns, checked on these records. */
    async function verify(args:Data,ctx:ToolContext,{book,data,context,revision}:Pick<Access,'book'|'data'|'context'|'revision'>) {
      const posted=exporting?await payoutPreparation(ctx.db,revision,data.id):undefined
      const item=posted
        ?exportEvidence(book,data,context,posted)
        :receiptEvidence(book,data,context)
      const evidence=exporting
        ?await exportRevision(item,exportStatement(book,data,context) as Data)
        :await payoutRevision(item)
      const payout={item,evidence}
      payoutBooks.set(args,{digest:await programmeDigest(book),asked:payout,preparation:posted?.guard})
      return {payout}
    }
    // One verified statement, independent of the size of the partner roster.
    const measure=(book:Book,data:Data,context:Context,payout?:Asked['payout']):ClassAndFacts[]=>exporting
      ?[{class:'sensitive',facts:{measure:1,kind:'payout statement'}}]:facts(classes,data,book,context,payout?.item)
    /** Whether a call that was asked on older records still does the same on these. */
    async function judged(args:Data,ctx:ToolContext,{book,data,context,snapshot}:Access,running=false) {
      const known=verdicts.get(args)
      if(known?.saved===snapshot.saved)return known.verdict
      const verdict=await judge({name,title,ctx,context,data,classes,asked:args.revision,now:snapshot,running,
        ...(requiresPayoutEvidence&&{verify:async(at,revision)=>(await verify(args,ctx,{book:at,data,context,revision})).payout}),
        measure:(at,payout)=>measure(at,data,context,payout)})
      verdicts.set(args,{saved:snapshot.saved,verdict})
      return verdict
    }
    const tool:ToolDefinition={
      name:'rattan.'+name,title,
      description:(paged?.description??descriptions[name]??title+'. Supply the operation fields in data. See the operating guide for the record format.')+
        (delegation?' Only a separately signed, eligible roster admin needs both '+primary+' and '+delegation+' on one bearer. The extra alone fails.':''),
      scope:primary,classes,clauses,readOnly,untrusted:true,
      ...(paged?.revisionBound&&{target:async(args,ctx)=>paged.target((await guard(args,ctx)).revision)}),
      ...(name==='report.run'&&{
        async target(args,ctx){
          if(!projection(args))return null
          const access=await guard(args,ctx)
          return cohortTarget(await cohortProof(ctx,access),access.data)
        },
        async fixedRead(args,ctx){
          if(!projection(args))return null
          const access=await guard(args,ctx)
          const proof=await cohortProof(ctx,access)
          if((access.data.cohortPage as Data).continuation!==undefined&&
              !await paidReport(ctx,access.data,proof,rosterMeasure(access.book),args.revision)){
            throw new ToolRefusal('approval_evidence_changed','The paid cohort changed.')
          }
          return proof
        },
      }),
      inputSchema:paged?.schema??{
        type:'object',properties:{data:dataSchema(name),revision:{anyOf:[{type:'integer',minimum:0},{type:'string',pattern:'^[0-9a-f]{64}$'}]}},
        required:readOnly?[]:['data','revision'],additionalProperties:false,
      },
      outputSchema:{type:'object'},
      async classify(args,ctx,completed){
        const access=await guard(args,ctx)
        const {book,data,context,revision}=access
        if(projection(args)){
          try {
            checkCohortInput(book,data,context,args.revision)
          } catch {
            throw new ToolRefusal('invalid_arguments','Supply a fixed cohort window and a valid cohortPage.',
              {next:'Use start, end and a fixed past UTC outcomesThrough. Include revision for a positive offset.'})
          }
          if(await paidReport(ctx,data,await cohortProof(ctx,access),rosterMeasure(book),args.revision)){
            return [{class:'sensitive',facts:{measure:0,kind:'partner records'}}]
          }
        }
        if(paged){
          if(args.revision!==undefined&&args.revision!==revision)throw paged.changed(ctx,revision)
          return paged.classify(book,data,context,args.revision)
        }
        // A claimId-only call is a lookup even though this tool also writes.
        // Never replay an obsolete preparation packet as current material.
        if(completed&&name==='claim.link_crm'&&Object.keys(data).length===1&&args.revision!==revision){
          throw stale(revision)
        }
        // An earlier answer can still carry what was sent since. Never hand it out for a second send.
        if(completed&&name==='partner.invite'&&data.deliveryStatus===undefined&&data.withdraw===undefined){
          const delivered=deliveryHistory(book,String(data.id)).at(-1)?.status
          if(delivered)throw maybeSent(`The delivery of this offer is recorded as ${delivered}, so this earlier answer no longer applies and it may already have been sent.`,
            'Do not deliver it again. Read rattan.partner.read with data.inviteId, look at the sending service and tell the owner what you found.')
        }
        if(completed&&name==='handoff.assign'&&data.attemptId!==undefined){
          const state=attemptState(book,data.caseId,data.attemptId)
          // A held call hands its packet over when the agent first collects it. Any other has already answered once.
          // A verified attempt is settled, and its key keeps returning the original receipt.
          if(state&&state!=='verified'&&(state!=='reserved'||!await heldCall(ctx)))throw maybeSent(`Attempt ${JSON.stringify(data.attemptId)} was already handed out and is recorded as ${state}, so it may already have been sent.`,
            'Do not dispatch it again. Read rattan.handoff.cases, verify the original attempt at the sending service, record what you find and tell the owner.')
        }
        if(completed&&isCompany(context)){
          // The door validates admission against today's catalogue, then
          // evaluates the full original audit facts under current policy.
          return structuredClone(exporting?completed.filter(c=>c.class==='sensitive'):[...completed])
        }
        if(name==='draft.read'){
          try {
            const selected=selectDraft(book,data,context)
            return [{class:'sensitive',facts:{measure:selected.length,kind:'programme draft'}}]
          } catch {
            if(ctx.approvers.length)throw new ToolRefusal('approval_evidence_changed','The saved draft is no longer available.')
            throw new ToolRefusal('invalid_arguments','Supply an existing draft ID only.',
              {next:'Supply the saved ID or, with events:read, {eventUri} in data.id.'})
          }
        }
        if(!readOnly&&isCompany(context))asked.set(args,{book,data,ctx:context,revision})
        // Other entries can land while a person decides. The request stands while it still does what they read.
        if(!readOnly&&isCompany(context)&&args.revision!==revision){
          const held=await heldCall(ctx)
          if(held?.open||held?.late&&held.poll){
            const verdict=await judged(args,ctx,access)
            if(verdict.stands&&held.open)return verdict.classes
            if(ctx.approvers.length)throw ended(revision)
            if(!verdict.stands&&held.poll)throw ended(revision,verdict.change)
          }
          if(held)return measure(book,data,context)
        }
        if(!requiresPayoutEvidence){
          const measured=facts(classes,data,book,context)
          if(measured.some(row=>!Number.isSafeInteger(row.facts.measure)))throw new ToolRefusal('invalid_arguments',
            'Every amount must be a whole number of US cents. Nothing was saved.',{reason:'An amount is not a whole number of cents.',next:'Correct the amount and call again. The same idempotency_key still works.'})
          return measured
        }
        const stopped=readOnly||completed?null:await stoppedBefore(ctx)
        if(stopped)throw stopped
        try {
          if(args.revision!==revision)throw stale(revision)
          const {payout}=await verify(args,ctx,access)
          return measure(book,data,context,payout)
        } catch(error) {
          if(ctx.approvers.length)throw new ToolRefusal('approval_evidence_changed','The payout evidence changed before approval.')
          if(error instanceof ToolRefusal)throw error
          // Verification runs before sensitive policy. A ledger error can
          // identify a different batch or commission in the same history.
          if(exporting)throw new ToolRefusal('invalid_arguments','The prepared batch could not be verified.',
            {reason:'Expected one batch ID with consistent preparation and receipt history.',
              next:'Supply only the original batch ID. Reconcile the payout records before inspecting again.'})
          const closed=error instanceof Closed?error.next:undefined
          const reason=error instanceof Error&&(closed||error.constructor===Error)?error.message:'Check the payout records.'
          throw new ToolRefusal('invalid_arguments',`The receipt could not be verified. ${reason}`,
            {reason,next:closed??'Export the original batch and reconcile the event, amount and external reference before recording it.'})
        }
      },
      async authority(args,ctx) {
        if(!classes.includes('access'))return null
        const {data}=await guard(args,ctx)
        const raw=JSON.stringify(data,(_key,v)=>typeof v==='string'?v.trim().toLowerCase():v)
        if ([ctx.person.email,ctx.person.id,ctx.agent.id].some(id=>raw.includes(JSON.stringify(id.toLowerCase()))))
          throw new ToolRefusal('self_escalation',`rattan.${name} would widen the access of the person this agent acts for, or of this agent. Nothing ran.`)
        return {subject:String(data.id??data.partnerId??'partner'),widens:true}
      },
      summary:readOnly?undefined:async(args,ctx)=>{
        // Only a new call reaches this without approvers. One an approval already holds runs as it was approved.
        if(!ctx.approvers.length)checkFields(tool,name,args)
        const request=asked.get(args),verdict=verdicts.get(args)?.verdict
        const over={items:['The records changed after this request was made, so a yes would no longer do what it says. The agent has to ask again.']}
        const visible=await visibleRevision(request?{...request,context:request.ctx}:await guard(args,ctx))
        // Never ask a person about a call that can no longer run.
        if(args.revision!==visible&&!verdict?.stands){
          if(await wasAsked(ctx))return over
          throw stale(visible)
        }
        if(!request)return partnerRequestWords(name,title,(args.data??{}) as Data,isCompanyAmount(classes))
        const {revision:_,...call}=request
        let shown
        try {
          shown=verdict?.stands?verdict.words:await requestWords(name,title,{...call,payout:payoutBooks.get(args)?.asked})
        } catch(error) {
          if(await wasAsked(ctx))return over
          throw refusedData(name,true,error)
        }
        // One row keeps the call beside the words the person reads.
        const bytes=new TextEncoder().encode(JSON.stringify([args,shown])).length
        if(bytes>HELD_ARGUMENT_BYTES&&!await wasAsked(ctx))throw new ToolRefusal('held_call_too_large',
          `A person must approve this call. Together with what they have to read it is ${bytes} bytes, and at most ${HELD_ARGUMENT_BYTES} fit. Nothing ran and nobody was asked.`,
          {max_bytes:HELD_ARGUMENT_BYTES,sent_bytes:bytes,next:'Shorten it, or send it in smaller parts, each with its own idempotency_key.'})
        return requiresPayoutEvidence||!isCompanyAmount(classes)?shown:{...shown,items:[...shown.items??[],amountMeans.programme]}
      },
      async run(args,ctx){
        const access=await guard(args,ctx)
        const {context,data,book,revision,snapshot,delegate}=access
        const scoped=partnerRevision(context,data)
        const visible=await visibleRevision(access)
        // Check a cohort revision only after policy admits the read.
        const binding=projection(args)?cohortBinding:paged
        if(binding&&args.revision!==undefined&&args.revision!==revision)throw binding.changed(ctx,revision)
        const proof=projection(args)?await cohortProof(ctx,access):undefined
        const finishPage=proof?await admitPage(ctx,data,proof,rosterMeasure(book)):undefined
        // Here execute reloads the book. Bind the exact snapshot passed to the
        // projector, even if a replacement retained the numeric revision.
        let fixedRead:typeof proof
        const runCommands:Commands=proof?{...commands,[name]:async(snapshot,input,reader)=>{
          fixedRead=await cohortProof(ctx,{...access,book:snapshot,context:reader})
          if(fixedRead.snapshot!==proof.snapshot)throw cohortBinding.changed(ctx,revision)
          return cohortPage(snapshot,input,reader)
        }}:commands
        if(!readOnly&&args.revision!==visible){
          if(!ctx.approvers.length||!isCompany(context))throw stale(visible)
          if(!(await judged(args,ctx,access,true)).stands)throw ended(revision)
        }
        const subject=delegate??(!readOnly&&ctx.consent?(await businessMember?.(ctx.person))?.id:null)
        const admission=readOnly?undefined:writeAuthority(ctx,subject??null,context.role==='delegate')
        if(requiresPayoutEvidence&&admission){
          const classified=payoutBooks.get(args)
          if(!classified||classified.digest!==await programmeDigest(book))throw new ToolRefusal('revision_conflict',
            'The payout records changed during admission. Nothing was saved.',
            {current_revision:revision,next:'Export the batch again and check the transfer history before recording evidence.'})
          // Check the classified snapshot again on the final read or atomic append.
          admission.sql+=' AND EXISTS (SELECT 1 FROM rattan_revisions WHERE revision=? AND body=?)'
          admission.bindings.push(revision,snapshot.saved)
          if(classified.preparation){
            admission.sql+=' AND '+classified.preparation.sql
            admission.bindings.push(...classified.preparation.bindings)
          }
        }
        let outcome
        try {
          outcome=await execute(ctx.db,runCommands,name,data,context,!readOnly&&!exporting,proof||exporting?revision:snapshot,scoped,admission)
        } catch (e) {
          // The door keeps the key, so the same call cannot run twice, and says that the outcome is not known.
          if(e instanceof ToolRefusal||e instanceof Unconfirmed)throw e
          if(e instanceof AuthorityChanged&&exporting)throw new ToolRefusal('forbidden',
            'Access or the verified preparation changed during export. No statement was returned.',
            {next:'Check the current grant and original batch evidence before requesting a fresh export.'})
          if(e instanceof AuthorityChanged)throw new ToolRefusal('forbidden',
            `This agent's access changed while rattan.${name} ran (a pause, a revoked agent or consent, a changed role or a new policy revision), so nothing was saved.`,
            {next:'Send the call again with the same idempotency_key; the door checks current access and names the reason if it still does not hold.'})
          if(e instanceof Conflict){
            const latest=await current(ctx.db)
            if(binding)throw binding.changed(ctx,latest.revision)
            throw stale(scoped?await scoped(latest.book):latest.revision)
          }
          if(proof)throw new ToolRefusal('invalid_arguments','The cohort window or page is invalid.',
            {next:'Withhold partial results. Check the fixed window and use the offset and reference from one reply.'})
          throw refusedData(name,isCompany(context),e)
        }
        if(finishPage){
          if(!fixedRead)throw cohortBinding.changed(ctx,revision)
          const latest=await cohortProof(ctx,await guard(args,ctx))
          if(latest.snapshot!==fixedRead.snapshot)throw cohortBinding.changed(ctx,revision)
          finishPage(outcome.result as Data)
        }
        if(paged)await paged.check(ctx,revision,outcome.result)
        const {committedRevision,...response}=outcome
        const inviteId=name==='partner.invite'?data.id:name==='partner.read'?data.inviteId:undefined
        const signIn=isCompany(context)&&inviteId!==undefined
          ?await recipientSignIn(ctx.db,(await current(ctx.db)).book,inviteId,ctx.origin,context.now):undefined
        if(committedRevision!==null){
          ctx.emit(tool.name,await changeUri(ctx.operationId,name,committedRevision,subject??null,context,data))
        }
        return {result:JSON.parse(JSON.stringify({...response,...(signIn&&{recipientSignIn:signIn})})),fixedRead}
      }
    }
    const {run}=tool
    // Another entry can land between the last check and this write. The person said yes once, so look again.
    tool.run=async(args,ctx)=>{
      for(let tries=!readOnly&&ctx.approvers.length?3:1;;tries--){
        try { return await run(args,ctx) } catch(error) {
          if(tries<2||!(error instanceof ToolRefusal&&['conflict','revision_conflict'].includes(error.code)))throw error
        }
      }
    }
    const units=displayUnits[name]
    return units?withMoneyDisplay(tool,units):tool
  })
}

const isCompanyAmount=(classes:string[])=>classes.includes('money')||classes.includes('commitment')
