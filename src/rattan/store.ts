import { reportContext } from './report/withheld.ts'
import { applyChanges, changesBetween, inParts, under, type Change } from './change.ts'
import { ToolRefusal } from '../modules/agent-door/errors.ts'
import { emptyBook, type Book, type Context, type Commands, type Data } from './model.ts'

export class Conflict extends Error {}
export class AuthorityChanged extends Error {}
/** The save began and its answer never came. The records alone can tell whether it landed. */
export class Unconfirmed extends Error {}
const unconfirmed=(cause:unknown):never=>{
  if (cause instanceof ToolRefusal) throw cause
  throw new Unconfirmed('The answer to this save was lost, so it may or may not be recorded. Read the records before entering it again.',{cause})
}
export interface Admission { sql:string; bindings:(string|number|null)[] }
interface AgentAdmission extends Admission {
  append(sql:string,bindings:unknown[],rest:D1PreparedStatement[]):Promise<D1Result>
}
// saved is the newest row as stored. It carries a digest of the whole programme,
// so comparing that one row compares everything a reader was shown.
export interface Snapshot { revision:number; book:Book; base:number; saved:string|null }

// A revision keeps what it changed: [base, parts still to come, changes, digest, prepared batch].
// The base is the last revision saved whole (as every revision was before), or 0 for an empty programme.
type Saved=[number,number,Change[],(string|null)?,Prepared?]
interface Prepared { batch:Pick<Book['batches'][number],'id'|'partnerId'|'mode'|'cutoff'|'cents'>; batches:number; lines:number; receipts:number }

async function digest(text:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}

// Work through the programme one list of records at a time. The text of a whole
// programme, held several times over, would fill a Worker long before D1 fills.
export const partsOf=({extra,...lists}:Book):[string[],unknown][]=>[
  ...Object.entries(lists).map(([key,value]):[string[],unknown]=>[[key],value]),
  ...Object.entries(extra).map(([key,value]):[string[],unknown]=>[['extra',key],value]),
].filter(([,value])=>value!==undefined)
const nameOf=(path:string[])=>path.join('/')
const total=(hashes:Map<string,string>)=>digest(JSON.stringify([...hashes].sort(([a],[b])=>a<b?-1:1)))

/** One reference to everything in the programme. */
export async function programmeDigest(book:Book) {
  const hashes=new Map<string,string>()
  for (const [path,value] of partsOf(book)) hashes.set(nameOf(path),await digest(JSON.stringify(value)))
  return total(hashes)
}

// The same IDs recur across claims, facts, lines and payouts. Holding each text
// once keeps a programme of many years well inside one Worker's memory.
function shareText(value:unknown,seen:Map<string,string>):unknown {
  if (typeof value==='string') {
    const known=seen.get(value)
    if (known===undefined) seen.set(value,value)
    return known??value
  }
  if (value&&typeof value==='object') for (const [key,item] of Object.entries(value))
    if (typeof item==='string'||typeof item==='object') (value as Data)[key]=shareText(item,seen)
  return value
}

// One statement reads the base and every change after it, so the rows always belong together.
export async function current(db:D1Database,admission?:Admission,upTo=Number.MAX_SAFE_INTEGER):Promise<Snapshot> {
  const {results}=await db.prepare(`SELECT revision, body FROM rattan_revisions WHERE revision<=? AND revision>=(
      SELECT CASE json_type(body) WHEN 'array' THEN json_extract(body,'$[0]') ELSE revision END
      FROM rattan_revisions WHERE revision<=? ORDER BY revision DESC LIMIT 1)
    ${admission?'AND '+admission.sql:''} ORDER BY revision`)
    .bind(upTo,upTo,...admission?.bindings??[]).all<{ revision:number; body:string }>()
  if (admission && !results.length) throw new AuthorityChanged()
  return replay(results)
}

/** The programme after these rows, which start at a whole revision or at the first one. */
export function replay(rows:{ revision:number; body:string }[]):Snapshot {
  let book=emptyBook(),revision=0,base=0,left=0,saved:string|null=null
  const missing=()=>Error('A saved revision is missing. Restore the programme before continuing.')
  const seen=new Map<string,string>()
  for (const row of rows) {
    const body=shareText(JSON.parse(row.body),seen) as Book|Saved
    if (!Array.isArray(body)) {
      book=body
      base=row.revision
      left=0
    } else {
      if (body[0]!==base||row.revision!==revision+1||left&&body[1]!==left-1) throw missing()
      book=applyChanges(book,body[2])
      left=body[1]
    }
    revision=row.revision
    saved=row.body
  }
  // A backup can end inside a change that took several rows.
  if (left) throw missing()
  return {revision,book,base,saved}
}

function prepared({batches,lines,receipts}:Book):Prepared|undefined {
  const batch=batches.at(-1)
  if (!batch) return
  const {id,partnerId,mode,cutoff,cents}=batch
  return {batch:{id,partnerId,mode,cutoff,cents},batches:batches.length,lines:lines.length,receipts:receipts.length}
}

// The rows for one change. Almost every change is one row. They land together.
function changeRows(changes:Change[],state:string,base:number,batch?:Prepared) {
  const parts=inParts(changes)
  return parts.map((part,i)=>{
    const left=parts.length-1-i
    const row:Saved=left?[base,left,part]:[base,0,part,state]
    if (!left&&batch) row.push(batch)
    return JSON.stringify(row)
  })
}

// What the command changed, list by list, checked by applying it to what was there.
function changed(before:Map<string,string>,book:Book) {
  const changes:Change[]=[],now=new Set<string>(),texts=new Map<string,string>()
  for (const [path,value] of partsOf(book)) {
    const name=nameOf(path),text=JSON.stringify(value),old=before.get(name)
    now.add(name)
    if (text===old) continue
    texts.set(name,text)
    if (old===undefined) { changes.push([path,value]); continue }
    const part=changesBetween(JSON.parse(old),value)
    if (JSON.stringify(applyChanges(JSON.parse(old),JSON.parse(JSON.stringify(part))))!==text) throw Error('The change could not be saved exactly. Nothing was saved.')
    for (const change of part) changes.push(under(path,change))
  }
  for (const name of before.keys()) if (!now.has(name)) changes.push([name.startsWith('extra/')?['extra',name.slice(6)]:[name]])
  return {changes,texts,now}
}

// Each successful preparation appends one batch. A later revision can add
// receipts or corrections, but cannot identify a different preparation.
export async function payoutPreparation(db:D1Database,revision:number,id:unknown) {
  if(typeof id!=='string'||!id.trim())throw Error('A batch ID is required')
  const match=`operation='payout.prepare' AND revision<=?
    AND CASE json_type(body) WHEN 'array' THEN json_extract(body,'$[4].batch.id') ELSE json_extract(body,'$.batches[#-1].id') END=?`
  const {results}=await db.prepare(`SELECT revision, actor, occurred_at, body FROM rattan_revisions WHERE ${match} LIMIT 2`)
    .bind(revision,id).all<{revision:number;actor:string;occurred_at:string;body:string}>()
  if(results.length!==1)throw Error('Missing or ambiguous payout preparation')
  const [row]=results
  const guard={
    sql:`(SELECT COUNT(*)=1 AND MAX(actor=? AND occurred_at=? AND body=?) FROM rattan_revisions WHERE ${match})`,
    bindings:[row.actor,row.occurred_at,row.body,revision,id],
  }
  return {book:(await current(db,undefined,row.revision)).book,preparedBy:row.actor,preparedAt:row.occurred_at,guard}
}

// A write wins only if nobody has advanced the book since it was read. The unique
// revision also serialises two different batch ids prepared from the same balance.
export async function execute(db:D1Database, commands:Commands, name:string, input:Data,
                              ctx:Context, write:boolean, from?:Snapshot|number,
                              visibleRevision?:(book:Book)=>Promise<string>, admission?:AgentAdmission) {
  if (!Object.hasOwn(commands,name)) throw Error('Unknown operation')
  // Export has no append. Enforce its admission on the statement's own read.
  // Others can start from the snapshot their caller holds. The append refuses a stale one.
  const {revision,book,base,saved}=typeof from==='object'?from
    :await current(db,name==='payout.export'?admission:undefined)
  if (typeof from==='number' && from!==revision) throw new Conflict('The statement changed. Reopen it before continuing.')
  const before=new Map(partsOf(book).map(([path,value])=>[nameOf(path),JSON.stringify(value)]))
  const context=name==='report.run'||name==='report.export'?await reportContext(db,revision,book,ctx):ctx
  const result=await commands[name](book,input,context)
  const {changes,texts,now}=changed(before,book)
  if (!changes.length) return {revision:visibleRevision?await visibleRevision(book):revision,result,committedRevision:null}
  if (!write) throw Error('Read attempted to change the programme')
  const hashes=new Map<string,string>()
  for (const [part,text] of before) hashes.set(part,await digest(text))
  // Never build on rows that no longer add up to the programme they recorded.
  if (saved && base!==revision && (JSON.parse(saved) as Saved)[3]!==await total(hashes))
    throw Error('The saved programme does not match its own record. Restore it before continuing.')
  for (const part of before.keys()) if (!now.has(part)) hashes.delete(part)
  for (const [part,text] of texts) hashes.set(part,await digest(text))
  const [first,...rest]=changeRows(changes,await total(hashes),base,name==='payout.prepare'?prepared(book):undefined)
  const last=revision+1+rest.length
  const insert='INSERT INTO rattan_revisions (revision,actor,operation,occurred_at,body) SELECT ?,?,?,?,?'
  const row=(at:number,body:string)=>[at,ctx.actor,name,ctx.now,body]
  const values=row(revision+1,first)
  // A change fits only the programme it was made from. A restore can replace that one during the call.
  const start=saved===null?{sql:'1',bindings:[]}
    :{sql:'EXISTS (SELECT 1 FROM rattan_revisions WHERE revision=? AND body=?)',bindings:[revision,saved]}
  // The other parts follow in the same transaction, and only behind this first one.
  const others=rest.map((body,i)=>db.prepare(`${insert} WHERE EXISTS
    (SELECT 1 FROM rattan_revisions WHERE revision=? AND body=?) ON CONFLICT(revision) DO NOTHING`)
    .bind(...row(revision+2+i,body),revision+1,first))
  const responseRevision=visibleRevision?await visibleRevision(book):last
  // Keep revision uniqueness and the native checks in the guarded primary write.
  const [written]=admission
    ?[await admission.append(`${insert} WHERE ${admission.sql} AND ${start.sql} AND NOT EXISTS
      (SELECT 1 FROM rattan_revisions WHERE revision=?) AND`,[...values,...admission.bindings,...start.bindings,revision+1],others).catch(unconfirmed)]
    :await db.batch([db.prepare(`${insert} WHERE ${start.sql} ON CONFLICT(revision) DO NOTHING`).bind(...values,...start.bindings),...others]).catch(unconfirmed)
  if (!written.meta.changes) {
    if (admission && await db.prepare(`SELECT 1 WHERE ${start.sql} AND NOT EXISTS (SELECT 1 FROM rattan_revisions WHERE revision=?)`)
      .bind(...start.bindings,revision+1).first())
      throw new AuthorityChanged()
    throw new Conflict('A newer revision exists. Read it before continuing.')
  }
  return {revision:responseRevision,result,committedRevision:last}
}
