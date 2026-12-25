import { ToolRefusal, type AnswerEntry, type ToolContext } from '../../modules/agent-door/index.ts'

// Rattan writes carry `revision` (the programme's number for the company, the
// revision string of their own records for a partner or sales contact).
export const answers: Record<string, AnswerEntry> = {
  revision_conflict: f => ({
    message: `The records this call works on are now at revision ${JSON.stringify(f.current_revision)}, not the revision it sent. Nothing ran.`,
    next: `Read them again if the change matters to this call, then send it with revision ${JSON.stringify(f.current_revision)} and the same idempotency_key.`,
  }),
  // The save began and nobody knows whether it landed. What it records may have left before the call.
  execution_failed: f => ({
    message: `The call stopped after it started, so its change may or may not be saved${f.decision_id ? ` (decision ${f.decision_id})` : ''}. A message or transfer it is about may already have left.`,
    next: 'Do not send or pay anything again. Read the record afresh and look at the sending service or at finance, then tell the owner what you found. ' +
      'If only the record is missing, enter the same observed outcome again with the current revision and a new idempotency_key.',
  }),
}

/** This key's call stopped while it ran. Checks on today's records must not answer that nothing ran. */
export async function stoppedBefore(ctx: ToolContext) {
  const row = await ctx.db.prepare("SELECT decision_id FROM agent_door_calls WHERE agent=? AND key=? AND json_extract(outcome,'$.code')='execution_failed'")
    .bind(ctx.agent.id, ctx.idempotencyKey ?? null).first<{ decision_id: string }>()
  if (!row) return null
  const { message, next } = (answers.execution_failed as (f: object) => { message: string; next: string })(row)
  return new ToolRefusal('execution_failed', message, { uncertain: true, next })
}

/** For a repeated call whose earlier answer released something that may have been sent since. */
export const maybeSent = (message: string, next: string) => new ToolRefusal('conflict', message, { uncertain: true, next })

export const stale = (current: number | string) => {
  const fields = { current_revision: current }
  return new ToolRefusal('revision_conflict', (answers.revision_conflict as (f: object) => { message: string })(fields).message, fields)
}
