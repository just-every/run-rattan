import { ToolRefusal, type AnswerEntry } from '../../modules/agent-door/index.ts'

// Rattan writes carry `revision` (the programme's number for the company, the
// revision string of their own records for a partner or sales contact).
export const answers: Record<string, AnswerEntry> = {
  revision_conflict: f => ({
    message: `The records this call works on are now at revision ${JSON.stringify(f.current_revision)}, not the revision it sent. Nothing ran.`,
    next: `Read them again if the change matters to this call, then send it with revision ${JSON.stringify(f.current_revision)} and the same idempotency_key.`,
  }),
}

export const stale = (current: number | string) => {
  const fields = { current_revision: current }
  return new ToolRefusal('revision_conflict', (answers.revision_conflict as (f: object) => { message: string })(fields).message, fields)
}
