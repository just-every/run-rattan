import { readPlan } from '../../actions/sources.ts'
import { endingChoice } from '../../membership/ending.ts'
import { ownerEmail, records, type Invite } from '../../membership/records.ts'
import { wentBack } from '../../migration/went-back.ts'
import type { Book, Data } from '../../model.ts'
import { termsInWords } from '../../programme/words.ts'
import { byMode, count, day, listed, partnerName, plain, sum, usd, type Words } from './words.ts'

const sees = (role: unknown) => role === 'finance' ? 'sees earnings and statements' : role === 'sales' ? 'can submit introductions' : plain(role)
const contactList = (value: unknown) => listed((Array.isArray(value) ? value as Data[] : [])
  .map(contact => `${plain(contact?.email)} ${sees(contact?.role)}`))

// The owner's yes covers every rule, so the request shows them all. Today cuts a line after 1,000 characters.
const publish: Words = ({ data }) => {
  const rules = termsInWords(data).map(line => plain(line, Infinity)), short = (line: string) => line.length <= 1000
  return { target: { id: String(data.id) }, items: ['Publish these partner terms. No partner is told and no money moves.', ...rules.filter(short)],
    ...listed(rules.filter(line => !short(line))) }
}

const invite: Words = ({ book, data }) => {
  const saved = records(book).find((row): row is Invite => row.kind === 'invite' && row.id === data.id)
  const offer: Partial<Invite> = data.deliveryStatus === undefined && data.withdraw === undefined ? data : saved ?? data
  if (data.withdraw !== undefined) return { target: { id: String(data.id), name: `${plain(offer.name ?? data.id)}, offer withdrawn` }, items: [
    'Take this offer back. Nobody can accept it any more. Rattan tells nobody, so have the person told if they already know of it.',
    ...offer.email === undefined ? [] : [`Offered to ${plain(offer.email)}`],
    'With a sign-in link they already have, they can still read the closed offer.'] }
  return { target: { id: String(data.id), name: plain(offer.name ?? data.id), ...offer.email === undefined ? {} : { email: plain(offer.email) } }, items: [
    data.deliveryStatus === undefined ? 'Prepare an invitation without sending it or accepting terms.' : 'Record the observed delivery outcome.',
    ...data.deliveryStatus === undefined ? [] : [plain(data.deliveryStatus)],
    `Terms: ${plain(offer.termsId)}`, `This contact ${sees(offer.role)} once they accept`,
    ...offer.expiresAt === undefined ? [] : [`Open until ${day(offer.expiresAt)}`]] }
}

/** A partner leaves, or the company chooses afterwards what the later payments of its customers earn it. */
function ending(book: Book, after: Book, id: string, target: { id: string; name: string }) {
  const left = book.partners.some(row => row.id === id && row.endedAt), choice = endingChoice(after, id)
  const last = day(after.partners.find(row => row.id === id)?.endedAt)
  if (wentBack(book, id)) return { target: { ...target, name: `${target.name}, its place in Rattan ends` }, items: [
    'End this partner’s place in Rattan only. The old tool pays it, so end its account there too if it leaves for good. Its contacts lose access here.', `Ended on ${last}`] }
  const kept = new Set(choice?.saleIds), posted = book.lines.filter(line => line.partnerId === id && kept.has(line.saleId))
  return { target: { ...target, name: `${target.name}, ${left ? 'what it earns after leaving' : 'membership ends'}` }, items: [
    left ? 'This partner has already left. Choose what later payments of its customers earn it. Commission already posted is not taken back.'
      : 'End this partner’s membership. Its contacts lose access. Commission already earned stays owed.',
    `Ended on ${last}`,
    ...choice?.laterPayments === 'none' ? [
      'Later payments earn it nothing: every payment from that day on, also from customers it brought and whatever its terms say.',
      'Check first that your agreement with this partner allows that.',
      `Already posted for payments since that day, and not taken back: ${posted.length ? byMode(posted, rows => usd(sum(rows))).join(', ') : 'nothing'}`]
      : ['New customers no longer earn for it. Customers it brought who first paid before that day go on earning for it under its terms.']] }
}

const membership: Words = ({ book, data, after }) => {
  const id = String(data.applicationId === undefined ? data.id : data.partnerId)
  const target = { id: String(data.id ?? data.applicationId), name: plain(data.name ?? partnerName(book, id)) }
  if (data.applicationId !== undefined) return { target: { ...target, email: plain(data.email) }, items: [
    'Judge this application to join. It gives no access and sends nothing.', `Outcome: ${plain(data.outcome)}`,
    `Terms: ${plain(data.termsId)}`, `This contact ${sees(data.role)} once invited and accepted`] }
  if (data.changedAt !== undefined) return { target, items: [
    'Move the partner to another level from this date. Payments from then on earn its rate, also from present customers.',
    `New level: ${plain(data.termsId)}`, `From ${day(data.changedAt)}`] }
  if (data.termsId !== undefined) return { target, items: [
    'Import an existing agreement and set partner access. No new assent.', `Terms: ${plain(data.termsId)}`, `Agreed on ${day(data.acceptedAt)}`,
    ...data.endedAt === undefined ? [] : [`Ended on ${day(data.endedAt)}`]], ...contactList(data.contacts) }
  if (data.endedAt !== undefined) return ending(book, after, id, target)
  const [owner, next] = [ownerEmail(book, id), ownerEmail(after, id)]
  return { target: { ...target, name: partnerName(book, id) }, items: [
    data.contacts === undefined ? 'Change the details of this partner. Who has access stays the same.'
      : 'Change who has access for this partner. The contacts listed replace the present ones.',
    ...partnerName(after, id) === partnerName(book, id) ? [] : [`New name: ${partnerName(after, id)}`],
    ...next === owner ? [] : [`Looked after by ${plain(next)}${owner ? `, until now by ${plain(owner)}` : ''}`],
  ], ...contactList(data.contacts) }
}

const assign: Words = ({ book, data }) => {
  const id = String(data.caseId)
  const say = 'Reserve one attempt for the agent. Rattan sends nothing. The agent then carries the step out itself, as planned here.'
  // The run fetches the plan again and stops when it changed since this revision.
  if (!book.extra['actions.plans']?.some(plan => plan.id === id)) return { target: { id }, items: [say, 'No plan is saved for this work yet.'] }
  const plan = readPlan(book, id)
  return { target: { id, name: partnerName(book, plan.partnerId) }, items: [say, `Purpose: ${plain(plan.purpose)}`,
    `Goes to: ${plan.audience.map(name => plain(name)).join(', ')}`, ...plan.channel ? [`By: ${plain(plan.channel)}`] : [],
    `Due ${day(plan.dueAt)}`] }
}

const material: Words = ({ book, data }) => ({
  target: { id: String(data.id ?? data.version), name: plain(data.title ?? data.brandName ?? data.kind) },
  items: [data.partnerId === undefined ? 'Every partner it applies to can read it on the partner page. No message is sent.'
    : `${partnerName(book, data.partnerId)} can read it on the partner page. No message is sent.`,
  `Version ${plain(data.version)}`,
  ...data.kind === 'settings' ? [data.statementSharing === 'detail' ? 'Partners read the sale ID, the basis and the reason of each of their own entries.' : 'Partners read only the date and the amount of each of their own entries.',
    `Partners send their questions to ${plain(data.disputeEmail)}`] : [],
  ...data.source === undefined ? [] : [`Source: ${plain(data.source)}`], ...data.url === undefined ? [] : [plain(data.url, 1000)]],
  ...data.text === undefined ? {} : { text: String(data.text) } })

const billing: Words = ({ data }) => ({ target: { id: String(data.sourceId) }, items: [
  'Name where payments are recorded from. No charge is made and no payment service is changed.', `Provider: ${plain(data.provider)}, ${plain(data.mode)}`,
  ...data.account === undefined ? [] : [`Account ${plain(data.account)}`],
  ...Array.isArray(data.prices) ? [`Count payments for ${count(data.prices.length, 'price')}`] : []] })

export const partners: Record<string, Words> = {
  'programme.publish': publish, 'partner.invite': invite, 'partner.set_membership': membership,
  'handoff.assign': assign, 'portal.publish_material': material, 'source.configure': billing,
}
