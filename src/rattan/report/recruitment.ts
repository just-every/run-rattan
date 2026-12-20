import { requireCompany } from '../access.ts'
import { deliveryHistory, inviteStatus } from '../membership/index.ts'
import { acceptanceFor, contact, records, terms, type Invite } from '../membership/records.ts'
import type { Book, Context, Data, Partner } from '../model.ts'
import { recruitmentReference as reference } from '../revision.ts'
import { firstReferrals, referralReference } from './first-referrals.ts'
import { nonblank, utc } from './filters.ts'

export const maxOffers = 100

// Policy and execution use the same population. Page in ledger order so
// appending an invitation never moves another offer onto an earlier page.
export function invitationPage(book: Book, input: Data, ctx: Context) {
  requireCompany(ctx)
  const { limit = 50, offset = 0 } = input
  const start = utc(input.start)
  const end = input.end === undefined ? ctx.now : utc(input.end, true)
  if (Object.keys(input).some(key => !['start', 'end', 'limit', 'offset'].includes(key)) ||
      !start || !end || start > end || start > ctx.now ||
      typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > maxOffers ||
      typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Supply a UTC start, optional end and a valid invitation page.')
  }
  const cutoff = end < ctx.now ? end : ctx.now
  const selected = records(book).filter((row): row is Invite => {
    if (row.kind !== 'invite') return false
    const offeredAt = utc(row.at)
    return !!offeredAt && offeredAt >= start && offeredAt <= cutoff
  })
  const next = offset + limit
  return { start, cutoff, asOf: ctx.now, limit, offset, nextOffset: next < selected.length ? next : null,
    items: selected.slice(offset, next) }
}

function active(member: Partner, now: string) {
  return !member.endedAt || Date.parse(member.endedAt) > Date.parse(now)
}

function source(book: Book, invite: Invite) {
  const receipt = acceptanceFor(book, 'invite', invite.id)
  if (receipt && (receipt.actor !== invite.email || receipt.termsId !== invite.termsId ||
      !nonblank(receipt.evidence) || !utc(receipt.at) || Date.parse(receipt.at) < Date.parse(invite.at) ||
      Date.parse(receipt.at) >= Date.parse(invite.expiresAt))) {
    throw new Error('The invitation receipt could not be verified.')
  }
  return { invite, receipt, partnerId: receipt?.partnerId ?? invite.partnerId }
}

async function offer(book: Book, { invite, receipt, partnerId }: ReturnType<typeof source>, now: string) {
  const deliveries = deliveryHistory(book, invite.id)
  const last = deliveries.at(-1)
  const member = book.partners.find(row => row.id === partnerId)
  const inviteId = await reference(invite.id)
  const termsId = await reference(invite.termsId)
  // Source + sourceId identify the receipt. Free text and native-session
  // evidence can identify a person and must never be copied to this report.
  return {
    inviteId, partnerId: await reference(partnerId), offeredPartnerId: await reference(invite.partnerId),
    termsId, track: terms(book, invite.termsId).track, resendOf: invite.resendOf ? await reference(invite.resendOf) : null,
    offeredAt: invite.at, expiresAt: invite.expiresAt, status: inviteStatus(book, invite, now),
    delivery: { status: last?.status ?? 'prepared', recordedAt: last?.at ?? null, recordCount: deliveries.length },
    assent: receipt ? { source: receipt.source, sourceId: inviteId, termsId, at: receipt.at } : null,
    recipientHasOfferedRole: !!member && active(member, now) && contact(member, invite.email)?.role === invite.role,
  }
}

export async function recruitment(book: Book, input: Data, ctx: Context) {
  const { items, ...page } = invitationPage(book, input, ctx)
  const sources = items.map(item => source(book, item))
  const ids = new Set(sources.map(item => item.partnerId))
  const offers = await Promise.all(sources.map(item => offer(book, item, page.asOf)))
  const accepted = offers.filter(item => item.assent)
  const { firstClaim, firstIntroduction } = firstReferrals(book, ids, page.asOf)
  const partners = await Promise.all(Array.from(ids, async partnerId => {
    const member = book.partners.find(row => row.id === partnerId)
    return {
      partnerId: await reference(partnerId),
      membership: member ? {
        status: active(member, page.asOf) ? 'active' : 'ended',
        termsId: await reference(member.termsId), acceptedAt: member.acceptedAt, endedAt: member.endedAt ?? null,
      } : null,
      firstClaim: await referralReference(firstClaim.get(partnerId)),
      firstIntroduction: await referralReference(firstIntroduction.get(partnerId)),
    }
  }))
  return {
    ...page,
    basis: {
      window: 'Inclusive UTC offer times. Delivery, assent and membership reflect records at asOf.',
      assent: 'Only the named recipient’s receipt for this invitation establishes assent. Delivery and registration grant no contact permission.',
      firsts: 'Earliest observed agency submissions by occurrence across terms, then claim ID. Registrations are separate from introductions.',
      counts: 'Page only. Count distinct partner IDs across pages. Firsts can predate offers.',
    },
    pageTotals: {
      offers: offers.length, partners: ids.size, acceptedOffers: accepted.length,
      acceptedPartners: new Set(accepted.map(item => item.partnerId)).size,
      partnersWithClaim: firstClaim.size, partnersWithIntroduction: firstIntroduction.size,
      firstIntroductionsInWindow: partners.filter(({ firstIntroduction: first }) =>
        first && first.occurredAt >= page.start && first.occurredAt <= page.cutoff).length,
    },
    offers, partners,
  }
}
