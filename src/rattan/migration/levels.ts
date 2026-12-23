/** Changes of level a partner made at the old tool, checked and carried so each past payment keeps the rate it earned. */
import { append } from '../membership/records.ts'
import { levelProblem } from '../membership/levels.ts'
import type { Book, Context, Partner, Terms } from '../model.ts'
import { byId, type ImportedClaim, type Issue, type Level, type Rows } from './rows.ts'

const inOrder = (rows: Level[]) => [...rows].sort((a, b) => a.changedAt < b.changedAt ? -1 : Number(a.changedAt !== b.changedAt))
const levelsOf = (rows: Rows, partnerId: string) => inOrder((rows.levels ?? []).filter(row => row.partnerId === partnerId))

export function validateLevels(rows: Rows, cutoff: string): Issue[] {
  const issues: Issue[] = []
  const terms = byId<Terms>(rows.terms), partners = byId<Partner>(rows.partners)
  const seen = new Map<string, Level>()
  for (const row of inOrder(rows.levels ?? [])) {
    const issue = (reason: string) => issues.push({ table: 'levels', sourceId: row.sourceId, reason })
    const partner = partners.get(row.partnerId), from = terms.get(row.previousTermsId), to = terms.get(row.termsId)
    if (!partner || !from || !to) { issue('change of level lacks matching partner or terms'); continue }
    const earlier = seen.get(partner.id)
    seen.set(partner.id, row)
    const problem = levelProblem(from, to, row.changedAt)
    if (problem) issue(`not a change of level: ${problem}`)
    if (row.changedAt <= partner.acceptedAt || row.changedAt > cutoff || (partner.endedAt && row.changedAt >= partner.endedAt)) {
      issue('change of level outside the membership or snapshot dates')
    }
    if (earlier && (earlier.changedAt === row.changedAt || earlier.termsId !== row.previousTermsId)) {
      issue('previousTermsId must be the level the partner had just before this change')
    }
  }
  for (const [id, last] of seen) if (last.termsId !== partners.get(id)?.termsId) {
    issues.push({ table: 'levels', sourceId: last.sourceId, reason: 'the partner’s termsId must be its level at the cutoff, after its last change' })
  }
  return issues
}

/** A partner with changes of level can hold claims and routes under each of its levels, dated when it had that level. */
export function heldTerms(rows: Rows, partner: Partner, termsId: string): boolean {
  return levelsOf(rows, partner.id).some(row => row.previousTermsId === termsId || row.termsId === termsId)
}

export function claimLevelProblem(rows: Rows, claim: ImportedClaim): string | undefined {
  const levels = levelsOf(rows, claim.partnerId)
  if (!levels.length) return undefined
  const then = levels.filter(row => row.changedAt <= claim.occurredAt).at(-1)?.termsId ?? levels[0].previousTermsId
  return then === claim.termsId ? undefined : `the partner was on ${then} when this customer was introduced, so the claim needs those terms`
}

export function addLevels(book: Book, rows: Rows, partnerId: string, ctx: Context): void {
  for (const { previousTermsId, termsId, changedAt, evidence } of levelsOf(rows, partnerId)) {
    append(book, { kind: 'terms', partnerId, previousTermsId, termsId, changedAt, evidence, actor: ctx.actor, at: ctx.now })
  }
}
