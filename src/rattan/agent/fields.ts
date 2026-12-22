import type { JsonSchema } from '../../modules/agent-door/types.ts'

type Fields = Record<string, JsonSchema>
const names = (list: string): Fields => Object.fromEntries(list.split(' ').map(name => [name, {}]))
const only = (properties: Fields): JsonSchema => ({ type: 'object', properties, additionalProperties: false })
const rows = (list: string): JsonSchema => ({ type: 'array', items: only(names(list)) })
const tables = names('terms partners claims facts entries settlements routes')

// These commands read their fields one by one, so a misspelled one would be
// lost without a word. Publishing the names lets the door refuse the call and
// name the field before anything is saved or approved. Each command still
// checks its own values. The other commands already refuse unknown fields.
const dataFields: Record<string, Fields> = {
  'partner.invite': names('id partnerId name email role termsId expiresAt ownerEmail resendOf applicationId deliveryStatus evidence'),
  'partner.set_membership': {
    ...names('id name termsId acceptedAt endedAt evidence ownerEmail acceptedBy applicationId formId partnerId email role outcome identityEvidence'),
    contacts: rows('email role'),
  },
  'tracking.observe': names('kind url evidence code id linkId linkSource clickedAt occurredAt mode consent saleId'),
  'tracking.issue': names('partnerId url expiresAt requestId'),
  'tracking.map_code': names('id code'),
  'tracking.inspect': names('saleId'),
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

export const dataSchema = (tool: string): JsonSchema => Object.hasOwn(dataFields, tool) ? only(dataFields[tool]) : { type: 'object' }
