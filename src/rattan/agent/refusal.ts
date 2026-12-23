import { ToolRefusal, type ToolContext } from '../../modules/agent-door/index.ts'
import { Closed, OwnEntry } from '../model.ts'

/** The company's agent reads the command's own sentence and can correct the call.
 * A partner's reason stays withheld where it could name another partner's record. */
export function refusedData(name: string, company: boolean, error: unknown): ToolRefusal {
  const reason = error instanceof OwnEntry || company && error instanceof Error ? error.message : undefined
  return new ToolRefusal('invalid_arguments', reason ? `rattan.${name} refused the data: ${reason}`
    : `rattan.${name} refused the data. The reason is withheld because it could name another partner's record.`,
  { ...reason ? { reason } : {}, next: reason && error instanceof Closed ? error.next : `Correct data to rattan.${name}'s record format (its description and the operating guide) and send it again with the same idempotency_key.` })
}

/** Whether a person was already asked about this call. The door reads the request again before a yes, and for the owner's Today. */
export async function wasAsked(ctx: ToolContext): Promise<boolean> {
  return ctx.approvers.length > 0 || !!await ctx.db.prepare(
    "SELECT 1 FROM agent_door_approvals WHERE json_extract(saved,'$.decision_id')=?").bind(ctx.operationId ?? null).first()
}
