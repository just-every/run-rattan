import { invalidArguments } from '../../modules/agent-door/arguments.ts'
import { ToolRefusal } from '../../modules/agent-door/errors.ts'
import { validateSchema } from '../../modules/agent-door/json-schema.ts'
import type { JsonSchema, ToolDefinition } from '../../modules/agent-door/types.ts'
import { mostSales } from '../many-sales.ts'

type Fields = Record<string, JsonSchema>
const names = (list: string): Fields => Object.fromEntries(list.split(' ').map(name => [name, {}]))
const only = (properties: Fields): JsonSchema => ({ type: 'object', properties, additionalProperties: false })
const rows = (list: string): JsonSchema => ({ type: 'array', items: only(names(list)) })
const saleIds: JsonSchema = { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, maxItems: mostSales, uniqueItems: true }
const tables = names('terms partners claims facts entries settlements routes levels')

// These commands read their fields one by one, so a misspelled one would be
// lost without a word. A new call is refused and the field named before anything
// is saved or approved. Each command still checks its own values. The other
// commands already refuse unknown fields.
const dataFields: Record<string, Fields> = {
  'partner.invite': names('id partnerId name email role termsId expiresAt ownerEmail resendOf applicationId deliveryStatus withdraw evidence'),
  'partner.set_membership': {
    ...names('id name termsId acceptedAt changedAt endedAt laterPayments evidence ownerEmail acceptedBy applicationId formId partnerId email role outcome identityEvidence'),
    contacts: rows('email role'),
  },
  'tracking.observe': names('kind url evidence code id linkId linkSource clickedAt occurredAt mode consent saleId reason'),
  'tracking.issue': names('partnerId url expiresAt requestId'),
  'tracking.map_code': names('id code'),
  'tracking.inspect': { ...names('saleId'), saleIds },
  'claim.resolve': { ...names('saleId claimId evidenceId'), saleIds },
  'handoff.sync': names('caseId'),
  'claim.reconcile_shadow': names('programme offering terms accepted rate window customer agency intro introduced affiliate code sale sold amount refund returned offset'),
  'migration.preview': {
    ...names('migrationId source sourceAccount snapshotId cutoff currency environment snapshotEvidence authorityEvidence brief'),
    gaps: rows('kind evidence'), rows: only(tables), mapping: only(tables), leave: rows('id reason'),
  },
  'migration.reconcile': {
    ...names('migrationId reconciliationId closeEvidence'),
    periods: rows('partnerId period sales renewals refunds revenueCents entries commissionCents settlements settledCents'),
    balances: rows('partnerId dueCents pendingCents providerHeldCents settledCents unresolvedReceipts'),
    routeChecks: rows('routeId checkedAt ownerEvidence testEvidence observedKey observedPartnerId observedOffering observedTarget previousPartnerRef previousTarget previousEvidence'),
  },
  'migration.apply': names('migrationId reconciliationId'),
  'migration.activate': {
    ...names('migrationId reconciliationId cutoff observedAt cutoffEvidence futureFundingEvidence'),
    funding: rows('partnerId dueCents owner evidence incumbentExclusionEvidence'),
    carry: only({ ...names('evidence linksExpireAt'), leave: rows('id reason'), disputes: rows('saleId claimId evidence actor occurredAt') }),
  },
  'migration.rollback': names('migrationId rollbackCutoff rollbackEvidence fundingEvidence'),
}

const closed = (tool: string): JsonSchema | undefined => Object.hasOwn(dataFields, tool) ? only(dataFields[tool]) : undefined

// The door checks a published schema before it looks for a saved outcome. A closed one would
// lock an agent out of a call that an approval already holds, so publish the names and stay open.
const open = (schema: JsonSchema): JsonSchema => {
  if (typeof schema === 'boolean') return schema
  const { additionalProperties: _, properties, items, ...rest } = schema
  return { ...rest, ...(properties ? { properties: Object.fromEntries(Object.entries(properties as Fields).map(([name, value]) => [name, open(value)])) } : {}),
    ...(items ? { items: open(items as JsonSchema) } : {}) }
}
export const dataSchema = (tool: string): JsonSchema => open(closed(tool) ?? { type: 'object' })

/** Refuse a new call that names a field its command would ignore. */
export function checkFields(tool: ToolDefinition, command: string, args: Record<string, unknown>) {
  const data = closed(command)
  if (!data) return
  const inputSchema = { type: 'object' as const, properties: { data } }
  if (validateSchema(inputSchema, { data: args.data })) return
  const { problems, ...found } = invalidArguments({ ...tool, inputSchema }, { data: args.data }, { data: args.data })
  const text = (problems as { field: string; expected: string }[]).map(row => `${row.field || 'data'} must be ${row.expected}.`).join(' ')
  throw new ToolRefusal('invalid_arguments', `${text} Nothing was saved.`, { ...found, problems,
    next: 'Correct this and call again. The same idempotency_key still works. Keep the original arguments when checking an earlier request.' })
}
