import { linkHistory } from '../claims/index.ts'
import type { Book, Data } from '../model.ts'
import { pipelineReference as reference } from '../revision.ts'
import { nonblank, utc } from './filters.ts'

const terminal = new Set(['declined', 'expired', 'won', 'lost'])
const statuses = new Set([...terminal, 'acknowledged', 'qualified', 'stage', 'transport'])
const outcomes = new Set(['submitted', 'acknowledged', 'failed', 'unknown'])

interface Milestone {
  id: string
  status: string
  occurredAt: string
  recordedAt: string
  transportStatus?: string
}

function milestone(row: Data, submitted: string, asOf: string): Milestone | null {
  const { id, status, transportStatus } = row
  const occurredAt = utc(row.occurredAt)
  const recordedAt = utc(row.recordedAt)
  if (!nonblank(id) || !nonblank(row.evidence) || !nonblank(status) || !statuses.has(status) ||
      !occurredAt || !recordedAt || occurredAt < submitted || occurredAt > recordedAt || recordedAt > asOf ||
      (status === 'stage' && !nonblank(row.stage))) return null
  if (status !== 'transport') return { id, status, occurredAt, recordedAt }
  if (!nonblank(transportStatus) || !outcomes.has(transportStatus)) return null
  return { id, status, occurredAt, recordedAt, transportStatus }
}

// A recording can arrive late. Never let append order decide between
// incompatible outcomes, or interpret an arbitrary stage label as a win.
async function progress(rows: Data[], submitted: string, asOf: string) {
  const seen = new Map<string, Data>()
  const events: Milestone[] = []
  let issue: string | null = null
  for (const row of rows) {
    const event = milestone(row, submitted, asOf)
    if (!event) {
      issue = 'invalid_milestone'
      continue
    }
    const prior = seen.get(event.id)
    if (prior) {
      if (prior.status !== row.status || prior.stage !== row.stage || prior.transportStatus !== row.transportStatus ||
          utc(prior.occurredAt) !== event.occurredAt || prior.evidence !== row.evidence) issue = 'conflicting_id'
      continue
    }
    seen.set(event.id, row)
    events.push(event)
  }
  events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || (a.id < b.id ? -1 : 1))
  const [last] = events
  const milestoneCount = events.length
  if (!last) return { milestoneCount, latestMilestone: null, issue }
  const conflict = events.find(event => event.occurredAt === last.occurredAt &&
    (event.status !== last.status || event.transportStatus !== last.transportStatus ||
      seen.get(event.id)?.stage !== seen.get(last.id)?.stage))
  if (conflict) {
    return { milestoneCount, latestMilestone: null, issue: 'simultaneous_milestones',
      conflict: { occurredAt: last.occurredAt, milestoneIds: await Promise.all([last.id, conflict.id].map(reference)) } }
  }
  const { id, ...detail } = last
  const latestMilestone = { milestoneId: await reference(id), ...detail }
  if (events.some(event => terminal.has(event.status) && event.status !== last.status)) {
    issue = terminal.has(last.status) ? 'conflicting_closures' : 'activity_after_close'
  }
  return { milestoneCount, latestMilestone, issue }
}

function crmLink(book: Book, claimId: string, asOf: string) {
  // Use claim.read_crm's journal order, including pre-journal links. The
  // current row mirrors the last transition and is never a second link.
  const history = linkHistory(book, claimId)
  const last = history.at(-1)
  if (!last) return { status: 'unlinked', historyCount: 0 }
  const recordedAt = utc(last.recordedAt)
  const readBackAt = utc(last.readBackAt)
  const historyCount = history.length
  if (recordedAt && recordedAt <= asOf) {
    if (last.status === 'withdrawn' && nonblank(last.withdrawnRef) && nonblank(last.reason)) {
      return { status: 'withdrawn', recordedAt, historyCount }
    }
    if (last.status === 'linked' && readBackAt && readBackAt <= recordedAt &&
        nonblank(last.externalRef) && last.externalRef === last.readBackRef &&
        nonblank(last.deliveryEvidence) && nonblank(last.readBackEvidence) &&
        last.deliveryEvidence.trim() !== last.readBackEvidence.trim()) {
      return { status: 'linked', recordedAt, readBackAt, corrected: nonblank(last.replaces), historyCount }
    }
  }
  return { status: 'ambiguous', historyCount }
}

type Submission = { claimId: string; partnerId: string; occurredAt: string }

export function followThrough(book: Book, items: Submission[], asOf: string) {
  const selected = new Map(items.map(item => [item.claimId, item]))
  const milestones = new Map<string, Data[]>()
  for (const row of book.extra['claims.milestones'] ?? []) {
    if (!nonblank(row.claimId) || !selected.has(row.claimId)) continue
    const list = milestones.get(row.claimId) ?? []
    list.push(row)
    milestones.set(row.claimId, list)
  }

  // A partner dispute has no mode of its own. Consult only the source mode
  // of the disputed outcome. Billing events never establish claim progress.
  const contested = new Set<string>()
  const disputes = book.extra['decision.disputes'] ?? []
  if (disputes.length) {
    const live = new Set(book.facts.filter(f => f.kind === 'sale' && f.id === f.saleId && f.mode === 'live').map(f => f.id))
    for (const row of disputes) {
      if (!nonblank(row.claimId) || !nonblank(row.saleId) || !live.has(row.saleId)) continue
      const item = selected.get(row.claimId)
      const at = utc(row.occurredAt)
      if (item && item.partnerId === row.partnerId && nonblank(row.evidence) && at && at <= asOf) contested.add(row.claimId)
    }
  }

  return async ({ claimId, occurredAt }: Submission) => {
    const details = await progress(milestones.get(claimId) ?? [], occurredAt, asOf)
    const crm = crmLink(book, claimId, asOf)
    const disputeRecorded = contested.has(claimId)
    const status = details.issue || crm.status === 'ambiguous' ? 'ambiguous'
      : disputeRecorded ? 'contested'
      : details.latestMilestone && terminal.has(details.latestMilestone.status) ? 'closed'
      : details.milestoneCount || crm.historyCount ? 'in_progress' : 'no_recorded_follow_through'
    return { status, ...details, disputeRecorded, crm }
  }
}
