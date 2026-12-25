import { companyScope } from '../agent/authority.ts'
import { agentTools } from '../agent/tools.ts'
import { esc, frame, row } from './frame.ts'

const jobs:Record<string,string>={
  workspace:'Find record IDs and read the current revision.',
  draft:'Save a private proposal and read back its unresolved terms.',
  programme:'Preview a rate change and publish dated terms.',
  partner:'Prepare an invitation or reconcile membership evidence. Only the named recipient can assent.',
  portal:'Check a partner’s view and publish current materials.',
  tracking:'Verify checkout evidence and trace an attributed sale.',
  claim:'Compare the introduction, attribution window and competing claim. Keep disputed evidence.',
  source:'Reconcile collections and adjustments from authorised sources.',
  commission:'Explain earnings, rounding, maturity and corrections.',
  payout:'The company can grant private inspection separately from preparing a batch or recording receipts. No tool transfers money.',
  report:'Check period totals and export supporting references.',
  migration:'Move a running programme in from another tool and prove its balances.',
  handoff:'Check authority, prepare the permitted action and verify its outcome.',
}

export function guide(brand:string){
  const tools=agentTools(async()=>null)
  const groups=Object.entries(jobs).map(([area,job])=>{
    const members=tools.filter(tool=>tool.name.startsWith('rattan.'+area+'.'))
    const entries=members.map(tool=>`<section class="panel"><h3>${esc(tool.name)}</h3>
      <p>${esc(tool.description)}</p>${row('Primary scope',tool.scope)}
      ${row('Conditional admin scope',companyScope(tool.name.slice('rattan.'.length))??'No company delegation')}
      ${row('Access',tool.name==='rattan.payout.export'?'Private inspection with a recorded decision':tool.readOnly?'Read':'Write')}
      ${row('Policy classes',tool.classes.join(', '))}${row('Contract',tool.clauses.join(', '))}</section>`).join('')
    return `<details id="${area}"><summary>${esc(area)} · ${members.length}</summary><div class="detail"><p>${esc(job)}</p>${entries}</div></details>`
  }).join('')
  return frame(brand,`<section class="narrow"><div class="eyebrow">Partnerships · MCP</div>
    <h1>Agent tools</h1><p>Use the signed /mcp connection. The current sponsor, role, scopes and policy determine which of these tools you can use. Pause stops agent work.</p>
    <h2>Who can act</h2>
    <p>Business currently signs only for the installation owner. Use the primary scope for each permitted operation. The computer is the executor. Its name or ID, an email address or an extra scope cannot give staff access.</p>
    <p>Business supplies no team roster. Only an issuer that also signs separate sponsors and a current roster could support admin delegation. An active admin outside partner memberships would need both scopes on one fresh bearer. The extra scope alone fails. A signed partner would keep only existing rights with the primary.</p>
    <p>Find conditional pairs by full tool name in rattan_company_scopes in the <a href="/.well-known/oauth-protected-resource/mcp">public resource metadata</a>. The signed tools/list shows tools within current grants, roles and answered policy classes. Each call checks the requested records. Never request extra scopes to change a role.</p>
    <p>Review lets the work proceed for later inspection by the chosen reviewers. Approval holds it until the designated person decides. Never approve your own work. Expiring a token leaves held work pending. To withdraw authority, have the company revoke that consent. Leave provider sign-ins and approvals, account creation, payments, paid plans and legal commitments to the owner.</p>
    <p>Record existing agreements and introductions only with evidence of the original actors. Policy can require review or approval of financial and agreement records. Recording a receipt moves no funds. Company delegation cannot supply a partner’s assent or file its dispute.</p>
    <p>Use rattan.claim.read_crm before acting and after any write or lost acknowledgement. A replay is historical. The authorised host independently checks the upstream identity, account and offering. Respect no-send choices.</p>
    <h2>Draft the first terms</h2>
    <p>Call rattan.programme.preview with the available terms under data. This reads without saving. Pass the returned revision and a unique idempotency_key alongside data to rattan.draft.save. Include a stable id, a proposal and any source, assumptions and partial terms in data.</p>
    <p>Check rattan.draft.read with data.id and open <a href="/app/drafts">Programme drafts</a>. Leave unknowns open. Neither a draft nor a preview authorises publication, invitations or payments.</p>
    <h2>Follow your writes</h2>
    <p>With events:read and the record’s read grant, call rattan.events.list. Pass cursor as after until an empty page leaves it unchanged. A saved draft or prepared invitation has the writing agent and sponsor on its event. With both grants, pass {eventUri: uri} as data.id to rattan.draft.read or as data.inviteId to rattan.partner.read. Check current status before acting.</p>
    <h2>Start a close</h2><p>Read rattan.workspace.read first. Put the operation fields in data. For writes, include revision and a unique idempotency_key alongside data. Reuse that key only for the same request.</p>
    <p>Use the first_referral prompt to take a new programme to its first reward. Use the review_claim, compare_migration and assemble_close prompts. Keep payment credentials and sign-in links out of arguments. Skip prohibited promotion.</p>
    <h2 id="invite">Prepare the first invitation</h2>
    <p>The owner decides the terms. Once published, call rattan.partner.invite and read recipientSignIn beside the result. If the recipient cannot sign in yet, the owner opens <a href="/app/partners">Partners</a> and chooses Give sign-in access on the offer, or ticks several waiting offers there. Then record deliveryStatus unknown, deliver the returned URL once and record the outcome.</p>
    <p>Only the named recipient can accept the displayed version in their own session. The owner can check the receipt with rattan.partner.read. The recipient tool rattan.partner.record_acceptance requires a separately signed recipient. The offer cannot grant installation access.</p>
    ${groups}
    <h2>Resume safely</h2><p>After revision_conflict, read the current evidence again. For agents_paused or policy_blocked, stop. If a permitted action needs a specific person, supply the reason and prepared material. Verify the outcome before resuming. If an answer is unclear, the message or transfer may have left. Do not repeat it. Read the record and look at the sending service or at finance, then tell the owner.</p>
    </section>`,true,200,'Agent tools')
}
