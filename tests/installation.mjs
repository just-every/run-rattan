import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { accessToken, policyEnvelope, signJws, seconds } from './agent-signing.mjs'
import { createAuthHandler } from '../src/modules/operator-auth/index.mjs'

// Resolve the intact foundation's bundler-style imports under Node stripping.
const foundation = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/auth.server.ts') || context.parentURL?.includes('/src/base/') || context.parentURL?.endsWith('/rattan/http.ts')) {
      if (/^\.\.?\/[a-z/-]+$/.test(specifier)) return next(specifier + '.ts', context)
      if (specifier === './branding.json') return { ...next(specifier, context), format: 'module' }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.endsWith('/src/branding.json')) return {
      format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(new URL(url), 'utf8'),
    }
    return next(url, context)
  },
})
const { agentResponse } = await import('../src/rattan/agent/index.ts')
const { operatorAuth } = await import('../src/auth.server.ts')
const { rattan }=await import('../src/rattan/http.ts')
const { agentTools }=await import('../src/rattan/agent/tools.ts')
foundation.deregister()

export function database(t,filename = ':memory:') {
  let sql = new DatabaseSync(filename)
  t.after(() => sql.close())
  const folder=new URL('../migrations/core/', import.meta.url)
  for (const file of readdirSync(folder).filter(name => name.endsWith('.sql')).sort()) {
    sql.exec(readFileSync(new URL(file,folder),'utf8'))
  }
  const prepare = (query, args = []) => ({
    bind: (...args) => prepare(query, args),
    first: async column => {
      const row = sql.prepare(query).get(...args)
      return row ? (column ? row[column] : row) : null
    },
    all: async () => ({ success: true, results: sql.prepare(query).all(...args) }),
    run: async () => {
      const statement = sql.prepare(query)
      if (statement.columns().length) {
        const results = statement.all(...args)
        return { success: true, results, meta: sql.prepare('SELECT changes() AS changes').get() }
      }
      return { success: true, results: [], meta: { changes: statement.run(...args).changes } }
    },
  })
  const batch = async statements => {
    sql.exec('BEGIN')
    try {
      const result = []
      for (const statement of statements) result.push(await statement.run())
      sql.exec('COMMIT')
      return result
    } catch (error) {
      sql.exec('ROLLBACK')
      throw error
    }
  }
  return {
    get sql() { return sql }, db: { prepare, batch },
    reopen() { sql.close(); sql = new DatabaseSync(filename) },
  }
}

const origin = 'https://rattan.test'
const business = 'example-business'
const installationId = 'rattan-test'
const subject = 'business-owner'
const email = 'owner@example.test'
export async function installation(t, filename, createStore = database, rosterInstallation = installationId) {
  const key = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const signer = { privateKey: key.privateKey, kid: 'test', issuer: 'https://business.test', installationId }
  const bindings = {
    AUTH_ORIGIN: origin, OWNER_EMAIL: email, MAIL_FROM: 'app@example.test', SETUP_TOKEN: crypto.randomUUID(), SESSION_SECRET: crypto.randomUUID(),
    RER_OWNER_CLAIM_ISSUER: signer.issuer, RER_OWNER_CLAIM_INSTALLATION_ID: signer.installationId,
    RER_OWNER_CLAIM_PUBLIC_KEYS: JSON.stringify({ test: await crypto.subtle.exportKey('jwk', key.publicKey) }),
  }
  bindings.RER_BUSINESS_TRUST = JSON.stringify({ v:1, issuer:signer.issuer, audience:origin,
    subject:rosterInstallation, keys:JSON.parse(bindings.RER_OWNER_CLAIM_PUBLIC_KEYS) })
  const store = await createStore(t, filename, bindings)
  const env = { ...bindings, get DB() { return store.db } }
  const req = (path, body, headers) => new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST', body: JSON.stringify(body),
    headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1', ...headers },
  })
  const auth = store.dispatch ?? createAuthHandler(operatorAuth(env))
  const claim = await auth(req('/auth/bootstrap', { token: env.SETUP_TOKEN, displayName: 'Owner' }))
  assert.equal(claim.status, 303)
  const cookie = claim.headers.get('set-cookie').split(';')[0]
  const request = store.dispatch ?? (request => rattan(request,env))
  let rosterRevision = 0
  const settingsRequest = async (team, detached=false) => {
    const iat=seconds()
    const settings=await signJws(signer.privateKey,signer.kid,'rer-business-settings+jwt',{
      v:1, iss:signer.issuer, aud:origin, sub:rosterInstallation, business, email, owner_id:subject,
      iat, exp:iat+300, jti:crypto.randomUUID(), rev:++rosterRevision, values:{}, logo:null, team,
      ...(detached?{detached:true}:{}),
    })
    return request(req('/api/rer/business-settings',{settings}))
  }
  const roster = async (team, detached=false) => {
    const response=await settingsRequest(team,detached)
    assert.equal(response.status,200,'signed roster')
    return (await response.json()).team
  }
  if (env.RER_BUSINESS_TRUST) await roster(null)
  const account = (path, body, headers) => auth(req('/auth/'+path,body,headers))
  const dispatch = store.dispatch ?? (request => agentResponse(request, env))
  const send = (path, body, headers) => dispatch(req(path, body, headers))
  const context = { signer, origin, business, person: { sub: subject, email }, surface: { specialist: 'partnerships', tools: [] },
    agentId: 'workflow-agent', consent: 'consent', revision: 0, seq: 0 }
  const adopt = async (document, options) => {
    const envelope = await policyEnvelope(context, document, options)
    const response = await send('/api/rer/agent-policy', { policy: envelope.policy })
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    Object.assign(context, { revision: envelope.payload.revision, seq: envelope.payload.seq })
  }
  const authorize = async overrides => {
    const scope = overrides?.scope ?? [...new Set(agentTools(async()=>null).map(tool=>tool.scope))].join(' ')
    const bearer = await accessToken(context, { scope, ...overrides })
    return (method,params)=>rpc(method,params,bearer)
  }
  const revokeAccess = async ({ jti, exp }) => {
    const iat = seconds()
    const revocation = await signJws(signer.privateKey, signer.kid, 'rer-agent-access-revocation+jwt', {
      iss: signer.issuer, aud: origin, business, installation_id: installationId, token_id: jti, token_exp: exp,
      iat, exp: iat + 300,
    })
    return send('/api/rer/agent-access/revoke', { revocation })
  }
  /** What the paired Business reads of one request to put it on the owner's Today. */
  const today = async ({ id, decision, actor, owner }, claims) => {
    const iat = seconds()
    const pull = await signJws(signer.privateKey, signer.kid, 'rer-native-approval-read+jwt', {
      v: 1, iss: signer.issuer, aud: origin, sub: installationId, jti: crypto.randomUUID(), iat, exp: iat + 50,
      business, manager: actor, owner, approval: id, decision, ...claims,
    })
    const response = await send('/api/rer/native-approval-read', { pull }, { 'Rer-Business-Today': 'v1',
      'Rer-Native-Approval-Owner-Authority': 'v1', 'Rer-Native-Approval-Policy-Change': 'v1' })
    return response.ok ? response.json() : { status: response.status }
  }
  const call = async (method,params,overrides) =>(await authorize(overrides))(method,params)
  const rpc = async (method,params,bearer) => {
    const version='2026-07-28'
    const name=method==='resources/read'?params.uri:params.name
    const _meta={'io.modelcontextprotocol/protocolVersion':version,
      'io.modelcontextprotocol/clientCapabilities':{elicitation:{url:{}}},
      'io.modelcontextprotocol/clientInfo':{name:'rattan-test',version:'1'},...params._meta}
    const response = await send('/mcp', { jsonrpc: '2.0', id: 1, method, params:{...params,_meta} }, {
      authorization: 'Bearer ' + bearer,'MCP-Protocol-Version':version,'Mcp-Method':method,
      ...(name?{'Mcp-Name':name}:{}),
    })
    const payload = await response.json()
    return payload.result ?? { status: response.status, error: payload.error }
  }
  const tool = (name, args = {}, overrides, _meta, requestState) => call('tools/call', { name: 'rattan.' + name, arguments: args, _meta, requestState }, overrides)
  return { send, adopt, tool, call, authorize, revokeAccess, today, cookie, get sql() { return store.sql }, reopen:store.reopen, env, request, roster, settingsRequest, account,
    get outboundRequests() { return store.outboundRequests } }
}
