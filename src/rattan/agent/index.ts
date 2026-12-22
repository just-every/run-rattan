import branding from '../../branding.json' with { type: 'json' }
import { authConfig, operatorAuth, runtimeBindings, type Bindings } from '../../auth.server.ts'
import { createAgentDoor, INSTALLER_GRANT_PATH, operatorAuthPeople, type Trust } from '../../modules/agent-door/index.ts'
import { ACCESS_REVOCATION_PATH } from '../../modules/agent-access-revocation/index.ts'
import { companyScope, currentMember } from './authority.ts'
import { capabilities, seed, specialist, visibleTools } from './discovery.ts'
import { agentTools } from './tools.ts'
import { changes } from './changes.ts'
import { answers } from './answers.ts'

export { capabilities, seed, specialist }

interface OwnerClaimBindings {
  RER_OWNER_CLAIM_ISSUER?: string
  RER_OWNER_CLAIM_INSTALLATION_ID?: string
  RER_OWNER_CLAIM_APP_ORIGIN?: string
  RER_OWNER_CLAIM_PUBLIC_KEYS?: string
}

function trust(env: Bindings & OwnerClaimBindings): Trust | null {
  const { RER_OWNER_CLAIM_ISSUER: issuer, RER_OWNER_CLAIM_INSTALLATION_ID: installationId,
    RER_OWNER_CLAIM_APP_ORIGIN: appOrigin, RER_OWNER_CLAIM_PUBLIC_KEYS: keys } = env
  if ([issuer, installationId, appOrigin, keys].every(value => value === undefined)) return null
  if (!issuer || !installationId || !keys || appOrigin !== undefined && appOrigin !== env.AUTH_ORIGIN) {
    throw new TypeError('Invalid owner-claim trust for the agent door')
  }
  const publicKeys: unknown = JSON.parse(keys)
  if (!publicKeys || typeof publicKeys !== 'object' || Array.isArray(publicKeys) || !Object.keys(publicKeys).length) {
    throw new TypeError('Invalid owner-claim public key ring')
  }
  return { issuer, installationId, appOrigin: env.AUTH_ORIGIN, publicKeys: publicKeys as Trust['publicKeys'] }
}

const paths = new Set([
  '/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp',
  '/api/rer/agent-policy', '/api/rer/agent-decisions', ACCESS_REVOCATION_PATH, INSTALLER_GRANT_PATH, '/agents',
])
const prompts = [
  ['first_referral', 'Reach the first referral outcome', 'Take a new programme to its first reward. Read each result before the next call. ' +
    '1. rattan.programme.preview, then rattan.programme.publish once the owner has agreed the terms. ' +
    '2. rattan.partner.invite. Follow recipientSignIn beside the result, deliver through the permitted channel, then confirm acceptance with rattan.partner.read. Only the recipient can accept. ' +
    '3. For a link, rattan.tracking.observe kind destination, then rattan.tracking.issue. Give the partner result.href. For a personal introduction use rattan.claim.record instead. ' +
    '4. After a verified payment, rattan.source.reconcile. For a link or code, record the checkout with rattan.tracking.observe, then rattan.tracking.inspect. ' +
    '5. rattan.claim.resolve, then rattan.commission.reconcile. Check issues and maturesAt. ' +
    '6. rattan.report.run with mode live. heldCents is still on hold and maturedOutstandingCents is ready to stage with rattan.payout.prepare. Paying stays with the owner.'],
  ['review_claim', 'Review a claim', 'To find live partner challenges with company permission, start with rattan.claim.disputes and empty data. ' +
    'Use the returned disputeRef with separately authorised rattan.claim.explain. Check history before acting again. A later decision alone cannot establish resolution. ' +
    'Have the host independently verify the account, offering and upstream identity. Check rattan.claim.read_crm for fresh status. Replayed writes are historical. Compare the competing claims, assigned terms, chronology and any prior deal. Record unresolved evidence without assigning credit.'],
  ['compare_migration', 'Compare the move', 'Move a running programme from another tool. Read rattan.migration.preview first, then preview, reconcile, apply and activate with carry. Prove counts, amounts, dates, open work and no-contact choices against the old tool. Agree with the owner when it stops and who makes each last payment.'],
  ['assemble_close', 'Assemble the close', 'Reconcile collections and reversals. Match payment ids and totals in rattan.source.inspect to the billing tool, without tax. Trace each adjustment, check outstanding receipts and do not repeat an unknown settlement. Use the authorised finance workflow and verify the outcome.'],
].map(([name, title, text]) => ({
  name: name!, title, description: text, clauses: ['PARTNER-AGENT-001'],
  messages: () => [{ role: 'user', content: { type: 'text', text } }],
}))

export async function agentResponse(request: Request, env: Bindings): Promise<Response | null> {
  const url = new URL(request.url)
  if (!paths.has(url.pathname) && !url.pathname.startsWith('/agents/api/') && !/^\/agents\/approvals\/[^/]+$/.test(url.pathname)) return null
  const bindings = runtimeBindings(env)
  if (url.origin !== bindings.AUTH_ORIGIN) return Response.json({ code: 'origin_refused' }, { status: 403 })
  const native = operatorAuthPeople({
    db: bindings.DB,
    allowList: authConfig(bindings).allowList,
    session: request => operatorAuth(bindings).getSession(request),
  })
  const people={...native,businessMember:currentMember(bindings.DB,native.businessMember!)}
  const tools=agentTools(people.person,env.RATTAN_ACTIONS,people.businessMember)
  const response=await createAgentDoor({
    seed, name: branding.name, specialist, origin: bindings.AUTH_ORIGIN, trust: trust(bindings), db: bindings.DB,
    people, tools, capabilities, prompts, answers, resources:[changes(people,bindings.AUTH_ORIGIN)],
    filterTools:visibleTools(bindings.DB,people.businessMember),
    instructions: 'Use existing authority under current policy. Business currently signs for the owner alone. Use the primary scope. The computer is the executor. Its ID, name, an email or extra scopes cannot establish staff access. ' +
      'Only a different issuer contract with signed team identities could support partner sponsors within existing primary rights or admin delegation. For a separately signed active admin outside partner memberships, look up the full tool name in rattan_company_scopes at /.well-known/oauth-protected-resource/mcp. Use one fresh bearer containing both authorised scopes. The extra alone fails. Check the first against com.runeditrun/scope in tools/list. No entry means no company delegation. Never grant yourself access or approval. Respect Pause, Stop, consent and no-send choices. A held request waits 30 days for its person, or as long as company policy says. Collect it by calling again with the same idempotency_key, under a new bearer if the first has ended. Reconcile the native record before considering a new request.' +
      'Check rattan.claim.read_crm with data.claimId before delivery and after any write or lost acknowledgement. Replays are historical receipts. Require independent host verification of the CRM account, offering and upstream identity. ' +
      'For the first partner, sale and reward, get the first_referral prompt. For a new programme, cite an offering on the company’s own site and label assumptions. Leave unknown terms out. ' +
      'With company access, preview flat terms under data via rattan.programme.preview (read only). Use its revision to save a private rattan.draft.save with data {id, proposal, source?, assumptions?, terms?} and a unique idempotency_key. ' +
      'Read back via rattan.draft.read with data {id}. Return the ID, assumptions, example or unresolved terms for the owner’s decision. A refused call answers with message (what happened) and next (how to proceed); follow next. For owner work request only the required primary. Never request a pair to change a role. Resume the same call with the same idempotency_key. ' +
      'With events:read and the native read grant, call rattan.events.list. Pass cursor as after until an empty page leaves it unchanged. For your draft.save or partner.invite change, pass {eventUri: uri} as data.id to rattan.draft.read or as data.inviteId to rattan.partner.read. ' +
      'Drafting grants no financial approval. Do not publish or invite during drafting. ' +
      'Use the programme terms and verified source evidence. Act within the current role and policy. Skip banned promotion. Leave provider sign-ins and approvals, account creation, payments, paid plans and legal commitments to the owner. For a reserved act, name the act, the record ID and the refusal code, keep working on the rest, then read the result back and resume.',
  }).handle(request)
  // A host needs the pair before requesting a token. Publish only static
  // requirements here. The signed list and policy still govern availability.
  if(response?.ok&&url.pathname.startsWith('/.well-known/oauth-protected-resource')){
    const metadata=await response.json<{scopes_supported:string[]}>()
    const rattan_company_scopes:Record<string,[string,string]>={}
    for(const tool of tools){
      if(tool.exposure==='invoke')continue
      const extra=companyScope(tool.name.slice(seed.length+1))
      if(!extra)continue
      rattan_company_scopes[tool.name]=[tool.scope,extra]
      metadata.scopes_supported.push(extra)
    }
    metadata.scopes_supported.sort()
    return Response.json({...metadata,rattan_company_scopes},{headers:response.headers})
  }
  return response
}
