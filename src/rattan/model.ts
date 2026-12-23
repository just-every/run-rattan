// Each installation has one company. Dates are ISO UTC. Amounts are integer USD cents.
export type Data = Record<string, unknown>
/** Which claim wins one customer: the kind named first, or with first the earliest claim. */
export const precedences = ['introduction', 'introduction-code-link', 'code', 'first'] as const
export interface Terms {
  id: string; programme: string; track: 'agency' | 'affiliate'; offering: string
  effectiveAt: string; windowDays: number; holdDays: number; renewalDays: number
  rateBps: number; bounty: number; minimum: number; disclosure: string
  precedence: typeof precedences[number]; bountyRefund: 'full' | 'prorate'
}
export interface Partner {
  id: string; name: string; termsId: string; acceptedAt: string; evidence: string
  contacts: { email: string; role: 'sales' | 'finance' }[]; endedAt?: string
}
export interface Claim {
  id: string; partnerId: string; customer: string; offering: string
  kind: 'introduction' | 'code' | 'link' | 'registration'
  occurredAt: string; evidence: string; actor: string; termsId: string
}
export interface Fact {
  id: string; saleId: string; customer: string; offering: string; occurredAt: string
  kind: 'sale' | 'refund' | 'dispute' | 'won' | 'lost'
  cents: number; evidence: string; mode: 'shadow' | 'test' | 'live'
}
export interface Decision {
  saleId: string; claimId: string | null; considered: string[]; reason: string
}
export interface Line {
  id: string; saleId: string; factId: string; partnerId: string; claimId: string; termsId: string
  mode: Fact['mode']; basis: number; cents: number; occurredAt: string; maturesAt: string; reason: string
}
export interface Batch {
  id: string; partnerId: string; mode: Fact['mode']; lineIds: string[]; cents: number; cutoff: string
  /** The tool a programme came from makes this payment, so the payout minimum here does not hold it back. */
  paidBySource?: true
  /** The payment had already left when this was prepared. Neither the minimum nor the waiting time holds it back. */
  paidOutside?: PaidOutside
}
export interface PaidOutside { cents: number; evidence: string; occurredAt: string }
export interface Receipt {
  id: string; batchId: string; status: 'submitted' | 'settled' | 'failed' | 'returned' | 'unknown'
  cents: number; evidence: string; occurredAt: string
  returnEvidence?: string // the bank's own record of a returned transfer, beside the transfer it undoes
}
export interface Book {
  terms: Terms[]; partners: Partner[]; claims: Claim[]; facts: Fact[]; decisions: Decision[]
  lines: Line[]; batches: Batch[]; receipts: Receipt[]
  // Additional module records keyed by namespace, e.g. extra['tracking'].
  extra: Record<string, Data[]>
}
export interface Context {
  actor: string; now: string; origin: string; partnerId?: string; role: 'owner' | 'delegate' | 'sales' | 'finance'
}
/** A refusal about the caller's own text or entries. It names no other record, so a partner can read it too. */
export class OwnEntry extends Error {}
/** A refusal that no corrected data can lift. next says what to do instead of sending the call again. */
export class Closed extends Error {
  readonly next: string
  constructor(message: string, next: string) {
    super(message)
    this.next = next
  }
}
// Commands work on a private copy. Throw Error to reject. The host checks authority,
// atomically saves all changes against the original revision and retains prior versions.
export type Command = (book: Book, input: Data, ctx: Context) => unknown
export type Commands = Record<string, Command>
export function emptyBook(): Book {
  return { terms: [], partners: [], claims: [], facts: [], decisions: [], lines: [], batches: [], receipts: [], extra: {} }
}
