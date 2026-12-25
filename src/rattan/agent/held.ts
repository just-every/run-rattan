import { usage, usageToday } from '../../modules/agent-door/audit.ts'
import { ToolRefusal, type ClassAndFacts, type ClassId, type ToolContext } from '../../modules/agent-door/index.ts'
import { decide } from '../../modules/agent-door/policy/decide.ts'
import type { PolicyDocument } from '../../modules/agent-door/policy/document.ts'
import type { Principal, Runtime } from '../../modules/agent-door/types.ts'
import { commands } from '../commands.ts'
import type { Book, Context, Data } from '../model.ts'
import { current, type Snapshot } from '../store.ts'
import { differing } from './request/effect.ts'
import { outcome, requestWords } from './request/index.ts'
import { plain, type Asked } from './request/words.ts'
import { onlyPartnerEntries } from './standing-call.ts'

/** A call that waits for a person can meet newer records than it was asked on. It stands while it still does the same. */
export type Verdict = { stands: true; classes: ClassAndFacts[]; words: Awaited<ReturnType<typeof outcome>>['words'] } | { stands: false; change: string }

/** The request this call opened: whether a person can still answer it, whether a yes came too late, and whether this is the agent asking again. */
export async function heldCall(ctx: ToolContext): Promise<{ open: boolean; late: boolean; poll: boolean } | null> {
  const row = await ctx.db.prepare(`SELECT state, json_extract(saved,'$.decision_id') AS decision, json_extract(saved,'$.expires_at') AS until, json_extract(result,'$.code') AS code FROM agent_door_approvals
    WHERE json_extract(saved,'$.decision_id')=?1 OR json_extract(saved,'$.principal.agent.id')=?2 AND coalesce(json_extract(saved,'$.claimKey'),json_extract(saved,'$.key'))=?3
    ORDER BY json_extract(saved,'$.decision_id')=?1 DESC LIMIT 1`)
    .bind(ctx.operationId ?? null, ctx.agent.id, ctx.idempotencyKey ?? null).first<{ state: string; decision: string; until: string; code: string | null }>()
  return row && { open: row.state === 'executing' || row.state === 'pending' && Date.parse(row.until) > ctx.now(),
    late: row.state === 'refused' && row.code === 'approval_evidence_changed', poll: row.decision !== ctx.operationId }
}

/** Whether the agent already has the answer of this finished call. A person's yes runs it before the agent collects the answer once. */
export async function answered(ctx: ToolContext): Promise<boolean> {
  const row = await ctx.db.prepare(`SELECT EXISTS(SELECT 1 FROM agent_door_approvals WHERE json_extract(saved,'$.decision_id')=c.decision_id) AS held,
    EXISTS(SELECT 1 FROM agent_door_audit WHERE agent=c.agent AND json_extract(row,'$.replay_of')=c.decision_id
      AND json_extract(row,'$.code') IS NULL AND json_array_length(row,'$.approval.by')>0) AS collected
    FROM agent_door_calls c WHERE c.agent=? AND c.key=?`).bind(ctx.agent.id, ctx.idempotencyKey ?? null).first<{ held: number; collected: number }>()
  return !row?.held || !!row.collected
}

/** The door decides policy on the amounts the owner read. A limit that today's records would pass still stops the call. */
async function admitted(ctx: ToolContext, then: ClassAndFacts[], now: ClassAndFacts[], running: boolean) {
  if (JSON.stringify(then) === JSON.stringify(now)) return true
  const row = await ctx.db.prepare('SELECT envelope, local_document FROM agent_door_state WHERE id=1').first<{ envelope: string | null; local_document: string | null }>()
  const document: PolicyDocument | null = row?.envelope ? JSON.parse(row.envelope).document : row?.local_document ? JSON.parse(row.local_document) : null
  if (!document) return true
  // Once it runs, the call is part of today's usage itself.
  const used = running ? () => 0 : usageToday(await usage({ tools: [{ classes: now.map(item => item.class) }], options: { db: ctx.db }, now: ctx.now } as unknown as Runtime, document, {} as Principal))
  const under = (classes: ClassAndFacts[]) => decide({ document, revision: null, usageToday: used,
    call: { seed: ctx.seed, specialist: ctx.agent.specialist ?? null, agent: ctx.agent.id, classes } })
  const asked = under(then), today = under(now)
  return today.result !== 'blocked' && today.result !== 'unset' && (today.approvers ?? []).every(ref => asked.approvers?.includes(ref))
}

const shown = (lines: string[]) => [...lines.slice(0, 6).map(line => `“${plain(line, 300)}”`), ...lines.length > 6 ? [`and ${lines.length - 6} more`] : []].join(', ')

export interface HeldCall {
  name: string; title: string; ctx: ToolContext; context: Context; data: Data; classes: ClassId[]
  /** The revision the call was asked on, and the records it meets now. */
  asked: unknown; now: Snapshot; running: boolean
  verify?: (book: Book, revision: number) => Promise<NonNullable<Asked['payout']>>
  measure: (book: Book, payout?: Asked['payout']) => ClassAndFacts[]
}
export async function judge({ name, title, ctx, context, data, asked, now, running, verify, measure }: HeldCall): Promise<Verdict> {
  const at = async (book: Book, revision: number) => {
    const payout = await verify?.(book, revision)
    return { classes: measure(book, payout), ...await outcome(name, title, { book, data, ctx: context, payout }) }
  }
  let then
  try {
    const { book, revision } = await current(ctx.db, undefined, Number(asked))
    if (revision !== asked) return { stands: false, change: 'The records it was asked on are no longer here.' }
    // A call that reads another service cannot be tried on a copy. What partners enter does not concern it.
    if (!Object.hasOwn(commands, name)) return await onlyPartnerEntries(book, now.book)
      ? { stands: true, classes: measure(book), words: await requestWords(name, title, { book, data, ctx: context }) }
      : { stands: false, change: 'The company’s records changed since.' }
    then = await at(book, revision)
  } catch { return { stands: false, change: 'What it did when it was asked can no longer be worked out.' } }
  let today
  try { today = await at(now.book, now.revision) } catch (error) {
    return { stands: false, change: `It would be refused now${error instanceof Error && error.message ? `: ${plain(error.message, 600)}` : '.'}` }
  }
  const was = then.said.filter(line => !today.said.includes(line)), is = today.said.filter(line => !then.said.includes(line))
  if (was.length || is.length) return { stands: false, change: [was.length ? `When it was asked: ${shown(was)}.` : '', is.length ? `Now: ${shown(is)}.` : ''].filter(Boolean).join(' ') }
  const lists = differing(then.effect, today.effect)
  if (lists.length) return { stands: false, change: `Somebody else changed a record that it changes too, in ${lists.map(list => list.replace('extra/', '')).join(', ')}.` }
  if (!await admitted(ctx, then.classes, today.classes, running)) return { stands: false, change: 'With today’s sales and commissions company policy no longer lets this person say yes to it.' }
  return { stands: true, classes: then.classes, words: then.words }
}

/** Without `change` the refusal is saved with the request, which keeps no customer, partner or sum once it is decided. */
export const ended = (revision: number, change = 'Repeat the call unchanged to read what changed.') => new ToolRefusal('approval_evidence_changed',
  `This request ended because a yes would no longer do what the person read. Nothing ran. ${change}`,
  { current_revision: revision, next: `Read the records again. If the call is still right, send it with revision ${revision} and a new idempotency_key. Tell the person what changed.` })
