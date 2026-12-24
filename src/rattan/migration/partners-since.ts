/** What changed here about the moved partners themselves, for a company that goes back to its old tool. */
import { endingChoice } from '../membership/ending.ts'
import { acceptedLater, termsChanges } from '../membership/levels.ts'
import { noContact } from '../membership/records.ts'
import type { Book } from '../model.ts'
import { byId, type Rows } from './rows.ts'

type Named = (partnerId: string) => { partnerId: string; partnerName: string }
const time = (value: string) => Date.parse(value)

interface Link { id: string; partnerId: string; migrationId?: string; url: string; code?: string; issuedAt: string; expiresAt: string }

export function partnersSince(book: Book, { id: migrationId, origin, rows, since }: { id: string; origin: string; rows: Rows; since: string }, until: string, named: Named) {
  const there = byId(rows.partners), plans = byId(book.terms), partners = book.partners.filter(row => there.has(row.id))
  const known = new Set(rows.levels?.map(row => JSON.stringify([row.partnerId, row.termsId, time(row.changedAt)])))
  return {
    // A change dated before the switch and recorded after it is as unknown there as a later one.
    levels: partners.flatMap(({ id }) => termsChanges(book, id)
      .filter(({ termsId, changedAt }) => !known.has(JSON.stringify([id, termsId, time(changedAt)])) && time(changedAt) < time(until))
      .map(({ previousTermsId, termsId, changedAt }) => ({ ...named(id), previousTermsId, previousProgramme: plans.get(previousTermsId)?.programme ?? null,
        termsId, programme: plans.get(termsId)?.programme ?? null, changedAt }))),
    // Accepted here for new customers only. The old tool would go on paying the share from before on them.
    newTerms: partners.flatMap(partner => acceptedLater(book, partner).filter(({ from }) => time(from) > time(since))
      .map(({ previousTermsId, termsId, from }) => {
        const previous = plans.get(previousTermsId!), next = plans.get(termsId)!
        return { ...named(partner.id), previousTermsId, previousRateBps: previous?.rateBps ?? null, termsId, rateBps: next.rateBps,
          ...(previous?.bounty || next.bounty ? { previousBounty: previous?.bounty ?? null, bounty: next.bounty } : {}), from }
      })),
    // The old tool still has the account of a partner who left here open, and one who had left before must not come back to life.
    ended: partners.filter(row => row.endedAt !== undefined && time(row.endedAt) <= time(until)).map(({ id, endedAt }) => ({
      ...named(id), endedAt, leftBefore: there.get(id)!.endedAt !== undefined,
      laterPayments: endingChoice(book, id)?.laterPayments ?? (book.claims.some(claim => claim.partnerId === id) ? 'earn' : null) })),
    noContact: partners.filter(row => noContact(book, row.id)).map(row => named(row.id)),
    // The old tool never had these. The address goes on opening its page and earns nobody anything.
    newLinks: ((book.extra.tracking ?? []) as unknown as Link[]).filter(link => link.migrationId !== migrationId && time(link.expiresAt) >= time(until) &&
      partners.some(row => row.id === link.partnerId && row.endedAt === undefined))
      .map(({ id, partnerId, url, code, issuedAt }) => ({ linkId: id, ...named(partnerId), address: new URL('/r/' + encodeURIComponent(id), origin).href, url, ...(code === undefined ? {} : { code }), issuedAt })),
  }
}
