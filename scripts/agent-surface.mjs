import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { validateAgentSurface } from '../node_modules/@runeditrun/rer/modules/agent-door/conformance/surface.mjs'
import { offers } from '../src/modules/agent-door/capabilities.mjs'
import { eventsTool } from '../src/modules/agent-door/events.ts'
import { companyScope } from '../src/rattan/agent/authority.ts'
import { capabilities, financeOnly, partnerTools, salesIntake, seed, specialist } from '../src/rattan/agent/discovery.ts'
import { agentTools } from '../src/rattan/agent/tools.ts'
import { fixtures } from './agent-journey.mjs'

// These are alternative routes into discovery. The company pair applies only
// to the admin route. A partner cannot borrow it to inspect company records.
function visibleTo(name, extra) {
  if (name === 'events.list') return ['sponsor']
  if (name === 'partner.record_acceptance') return ['acceptanceActor']
  const roles = []
  if (name !== 'claim.record_dispute') roles.push('owner')
  if (extra) roles.push('rosterAdmin')
  if (name === 'partner.read') roles.push('offerRecipient')
  if (salesIntake.has(name)) roles.push('salesIntake')
  if (partnerTools.has(name)) {
    if (!financeOnly.has(name)) roles.push('sales')
    roles.push('finance')
  }
  return roles
}

const discovery = {
  authorization: false,
  businessSponsor: 'owner',
  metadata: '/.well-known/oauth-protected-resource/mcp',
  transport: '/mcp',
  guide: 'docs/agent-surface.md',
  grants: {
    primaryRequired: true,
    rosterAdmin: { allOfByTool: '#/rattan_company_scopes', sameBearer: true },
    precedence: 'For a non-owner, supplying the exact extra selects the rosterAdmin check even on a shared tool.',
  },
  visibility: 'visibleTo lists alternatives under current policy and answered classes. Check server/discover and tools/list for this sponsor. Calls recheck authority, record access, policy, Pause, Stop and revocation.',
  roles: {
    sponsor: 'Authenticated sponsor. Only visible retained events.',
    owner: 'Installation owner. Business currently signs only for this sponsor.',
    rosterAdmin: 'Separate signed active Business admin with matching identity, verified address and consent, outside all partner contacts. No delegation without a pair.',
    offerRecipient: 'Named invitation or application recipient. Own offer only, even before membership.',
    acceptanceActor: 'Actor of an existing native acceptance with active membership. Own receipt only. Cannot assent by tool.',
    sales: 'Active sales contact on the selected partner. Own records only.',
    salesIntake: 'Active sales contact submitting their own claim under their membership revision. No claimId milestones.',
    finance: 'Active finance contact on the selected partner. Own records only.',
  },
  journey: 'Disposable synthetic lab only. The harness supplies the named sponsor, fresh idempotency keys, native recipient assent and the local action source. No delivery or payment.',
}

export function renderAgentSurface() {
  // Read definitions only. No invocation, person lookup, storage or network.
  const definitions = agentTools().filter(tool => tool.exposure !== 'invoke')
  if (offers(capabilities, 'events')) definitions.push(eventsTool({ options: { seed } }))
  const rattan_company_scopes = {}
  const tools = definitions.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    .map(({ name, scope, readOnly, classes, clauses, description }) => {
      const local = name.slice(seed.length + 1)
      const extra = companyScope(local)
      if (extra) rattan_company_scopes[name] = [scope, extra]
      return {
        name, scope, readOnly, classes, clauses, visibleTo: visibleTo(local, extra), description,
        // Configuring an existing billing source cannot grant the sponsor access.
        ...(local === 'source.configure' && { sponsorEscalation: false }),
      }
    })
  const surface = {
    schema: 'rer-agent-surface/1', seed, specialist, capabilities, discovery,
    tools, rattan_company_scopes, resources: [], notTools: [], ...fixtures(tools),
  }
  const contract = readFileSync(new URL('../CONTRACT.md', import.meta.url), 'utf8')
  const { points, ok } = validateAgentSurface(surface, { contract })
  if (!ok) throw Error(points.filter(point => !point.ok).map(point => point.detail).join('\n'))
  return JSON.stringify(surface, null, 2) + '\n'
}

if (process.argv[1] === import.meta.filename) {
  const mode = process.argv[2]
  if (!['check', 'write'].includes(mode)) throw Error('Use node scripts/agent-surface.mjs check|write')
  execFileSync(process.execPath, ['src/base/contract-docs.mjs', mode], { stdio: 'inherit' })
  const expected = renderAgentSurface()
  const path = 'agent-surface.json'
  if (mode === 'write') writeFileSync(path, expected)
  else if (readFileSync(path, 'utf8') !== expected) throw Error('Stale agent-surface.json. Run node scripts/agent-surface.mjs write.')
}
