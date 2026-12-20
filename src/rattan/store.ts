import { reportContext } from './report/withheld.ts'
import { emptyBook, type Book, type Context, type Commands, type Data } from './model.ts'

export class Conflict extends Error {}
export class AuthorityChanged extends Error {}
interface Admission { sql:string; bindings:(string|number|null)[] }
export interface Snapshot { revision:number; book:Book }

export async function current(db:D1Database):Promise<Snapshot> {
  const row=await db.prepare('SELECT revision, body FROM rattan_revisions ORDER BY revision DESC LIMIT 1')
    .first<{ revision:number; body:string }>()
  return row ? { revision:row.revision, book:JSON.parse(row.body) } : {revision:0, book:emptyBook()}
}

// A write wins only if nobody has advanced the book since it was read. The unique
// revision also serialises two different batch ids prepared from the same balance.
export async function execute(db:D1Database, commands:Commands, name:string, input:Data,
                              ctx:Context, write:boolean, expected?:number,
                              visibleRevision?:(book:Book)=>Promise<string>, admission?:Admission) {
  if (!Object.hasOwn(commands,name)) throw Error('Unknown operation')
  const {revision,book}=await current(db)
  if (expected!==undefined && expected!==revision) throw new Conflict('The statement changed. Reopen it before continuing.')
  const before=JSON.stringify(book)
  const context=name==='report.run'||name==='report.export'?await reportContext(db,revision,book,ctx):ctx
  const result=await commands[name](book,input,context)
  const body=JSON.stringify(book)
  const responseRevision=visibleRevision?await visibleRevision(book):before===body?revision:revision+1
  if (before===body) return {revision:responseRevision,result}
  if (!write) throw Error('Read attempted to change the programme')
  const saved=await db.prepare(`INSERT INTO rattan_revisions (revision,actor,operation,occurred_at,body)
    SELECT ?,?,?,?,? WHERE ${admission?.sql??'1'} ON CONFLICT(revision) DO NOTHING`)
    .bind(revision+1,ctx.actor,name,ctx.now,body,...admission?.bindings??[]).run()
  if (!saved.meta.changes) {
    if (admission && !await db.prepare('SELECT 1 FROM rattan_revisions WHERE revision=?').bind(revision+1).first())
      throw new AuthorityChanged()
    throw new Conflict('A newer revision exists. Read it before continuing.')
  }
  return {revision:responseRevision,result}
}
