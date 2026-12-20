// Exercise the emitted Worker with the same signed MCP fixtures as the source tests.
// Run after build with RATTAN_BUILT_WORKER=1 and the settled-sale test name.
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { unstable_splitSqlQuery } from 'wrangler'

const require = createRequire(import.meta.url)
const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve('wrangler'))('miniflare')

export async function workerStore(t, filename, bindings, actions) {
  let outboundRequests = 0
  function start(root = resolve('dist/server')) {
    const config = JSON.parse(readFileSync(resolve(root, 'wrangler.json'), 'utf8'))
    return new Miniflare(convertV4MiniflareOptions({
      upstream: bindings.AUTH_ORIGIN, cf: false, logRequests: false, modulesRoot: root, resourcePersistencePath: filename,
      modules: [config.main, ...readdirSync(resolve(root, 'assets')).filter(f => f.endsWith('.js')).map(f => 'assets/' + f)]
        .map(path => ({ type: 'ESModule', path: resolve(root, path) })),
      compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags,
      bindings: { ...bindings, MAIL_PROVIDER: 'none' }, d1Databases: ['DB'],
      serviceBindings: actions ? { RATTAN_ACTIONS: actions } : {},
      outboundService: () => {
        outboundRequests++
        return new Response(null, { status: 403 })
      },
    }))
  }
  let worker = start()
  t.after(() => worker.dispose())
  let db = await worker.getD1Database('DB')
  const folder = new URL('../migrations/core/', import.meta.url)
  for (const file of readdirSync(folder).filter(name => name.endsWith('.sql')).sort()) {
    const statements = unstable_splitSqlQuery(readFileSync(new URL(file, folder), 'utf8'))
    await db.batch(statements.map(query => db.prepare(query)))
  }
  return {
    get db() { return db },
    get outboundRequests() { return outboundRequests },
    async reopen(root) {
      await worker.dispose()
      worker = start(root)
      db = await worker.getD1Database('DB')
    },
    async dispatch(request) {
      return worker.dispatchFetch(request.url, {
        method: request.method, headers: Object.fromEntries(request.headers),
        body: request.body ? await request.text() : undefined, redirect: 'manual',
      })
    },
  }
}
