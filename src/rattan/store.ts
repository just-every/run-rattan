import { reportContext } from './report/withheld.ts'
import { emptyBook, type Book, type Context, type Commands, type Data } from './model.ts'

export class Conflict extends Error {}
export class AuthorityChanged extends Error {}
export interface Admission { sql:string; bindings:(string|number|null)[] }
interface AgentAdmission extends Admission { append(sql:string,bindings:unknown[]):Promise<D1Result> }
export interface Snapshot { revision:number; book:Book }

export async function current(db:D1Database,admission?:Admission):Promise<Snapshot> {
  const query=admission
    ?db.prepare(`SELECT revision, body FROM rattan_revisions WHERE revision=(SELECT MAX(revision) FROM rattan_revisions)
      AND ${admission.sql}`).bind(...admission.bindings)
    :db.prepare('SELECT revision, body FROM rattan_revisions ORDER BY revision DESC LIMIT 1')
  const row=await query.first<{ revision:number; body:string }>()
  if (admission && !row) throw new AuthorityChanged()
  return row ? { revision:row.revision, book:JSON.parse(row.body) } : {revision:0, book:emptyBook()}
}

// Each successful preparation appends one batch. A later revision can add
// receipts or corrections, but cannot identify a different preparation.
export async function payoutPreparation(db:D1Database,revision:number,id:unknown) {
  if(typeof id!=='string'||!id.trim())throw Error('A batch ID is required')
  const match=`operation='payout.prepare' AND revision<=? AND json_extract(body,'$.batches[#-1].id')=?`
  const {results}=await db.prepare(`SELECT actor, occurred_at, body FROM rattan_revisions WHERE ${match} LIMIT 2`)
    .bind(revision,id).all<{actor:string;occurred_at:string;body:string}>()
  if(results.length!==1)throw Error('Missing or ambiguous payout preparation')
  const [row]=results
  const guard={
    sql:`(SELECT COUNT(*)=1 AND MAX(actor=? AND occurred_at=? AND body=?) FROM rattan_revisions WHERE ${match})`,
    bindings:[row.actor,row.occurred_at,row.body,revision,id],
  }
  return {book:JSON.parse(row.body) as Book,preparedBy:row.actor,preparedAt:row.occurred_at,guard}
}

// A write wins only if nobody has advanced the book since it was read. The unique
// revision also serialises two different batch ids prepared from the same balance.
export async function execute(db:D1Database, commands:Commands, name:string, input:Data,
                              ctx:Context, write:boolean, expected?:number,
                              visibleRevision?:(book:Book)=>Promise<string>, admission?:AgentAdmission) {
  if (!Object.hasOwn(commands,name)) throw Error('Unknown operation')
  // Export has no append. Enforce its admission on the statement's own read.
  const {revision,book}=await current(db,name==='payout.export'?admission:undefined)
  if (expected!==undefined && expected!==revision) throw new Conflict('The statement changed. Reopen it before continuing.')
  const before=JSON.stringify(book)
  const context=name==='report.run'||name==='report.export'?await reportContext(db,revision,book,ctx):ctx
  const result=await commands[name](book,input,context)
  const body=JSON.stringify(book)
  const responseRevision=visibleRevision?await visibleRevision(book):before===body?revision:revision+1
  if (before===body) return {revision:responseRevision,result,committedRevision:null}
  if (!write) throw Error('Read attempted to change the programme')
  const insert='INSERT INTO rattan_revisions (revision,actor,operation,occurred_at,body) SELECT ?,?,?,?,?'
  const values=[revision+1,ctx.actor,name,ctx.now,body]
  // Keep revision uniqueness and the native checks in the guarded primary write.
  const saved=admission
    ?await admission.append(`${insert} WHERE ${admission.sql} AND NOT EXISTS
      (SELECT 1 FROM rattan_revisions WHERE revision=?) AND`,[...values,...admission.bindings,revision+1])
    :await db.prepare(`${insert} WHERE 1 ON CONFLICT(revision) DO NOTHING`).bind(...values).run()
  if (!saved.meta.changes) {
    if (admission && !await db.prepare('SELECT 1 FROM rattan_revisions WHERE revision=?').bind(revision+1).first())
      throw new AuthorityChanged()
    throw new Conflict('A newer revision exists. Read it before continuing.')
  }
  return {revision:responseRevision,result,committedRevision:revision+1}
}
