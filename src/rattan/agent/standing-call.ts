import type { ToolContext } from '../../modules/agent-door/index.ts'
import type { Book, Data } from '../model.ts'
import { current, programmeDigest, type Snapshot } from '../store.ts'
import { wasAsked } from './refusal.ts'

const submissions = 'claims.submissions', drafts = 'claims.drafts', disputes = 'decision.disputes'

/** The programme without the records added to these lists since. */
function upTo(before: Book, now: Book): Book {
  const extra = { ...now.extra }
  for (const key of [submissions, drafts, disputes]) {
    const old = before.extra[key]
    if (old) extra[key] = (now.extra[key] ?? []).slice(0, old.length)
    else delete extra[key]
  }
  return { ...now, claims: now.claims.slice(0, before.claims.length), extra }
}

/** Whether partners' own introductions, drafts and disputes are all that was added. */
async function onlyPartnerEntries(before: Book, now: Book): Promise<boolean> {
  const added = (key: string): Data[] => (now.extra[key] ?? []).slice(before.extra[key]?.length ?? 0)
  const entered = added(submissions), claims = now.claims.slice(before.claims.length)
  return entered.every(row => row.recordedBy === row.actor) && added(drafts).every(row => row.preparedBy === row.actor)
    && claims.length === entered.length && claims.every((claim, i) => claim.id === entered[i]!.id)
    && await programmeDigest(upTo(before, now)) === await programmeDigest(before)
}

/** A call that waits for a person outlives what partners enter meanwhile. The door still compares every word and
 * amount the person read with what the call would do now, so an entry that changes either ends the request. */
export async function stillStands(revision: unknown, now: Snapshot, ctx: ToolContext): Promise<boolean> {
  if (typeof revision !== 'number' || revision >= now.revision || !await wasAsked(ctx)) return false
  const before = await current(ctx.db, undefined, revision)
  return before.revision === revision && onlyPartnerEntries(before.book, now.book)
}
