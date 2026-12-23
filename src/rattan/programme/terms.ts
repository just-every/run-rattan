import { precedences, type Data, type Terms } from '../model.ts'

export interface ProgrammeTerms extends Terms {
  currency: 'USD'
  eligibleCustomers: 'new' | 'existing' | 'any'
  qualification: 'paid-sale'
  payoutSchedule: 'weekly' | 'monthly' | 'manual'
  adjustmentRule: 'carry-forward' | 'manual-review'
  promotion: string
}

export interface Issue {
  field: string
  reason: string
}

export function field(input: Data, name: string): unknown {
  return Object.hasOwn(input, name) ? input[name] : undefined
}

export function opaqueId(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

export function nonnegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? Math.abs(value)
    : undefined
}

export function utc(value: unknown): string | undefined {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|\+00:00))?$/.test(value)) {
    return undefined
  }
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return undefined
  const canonical = new Date(timestamp).toISOString()
  const dayOrSecond = value.length === 10 ? value : value.slice(0, 19)
  return canonical.startsWith(dayOrSecond) ? canonical : undefined
}

function choice<T extends string>(...options: T[]) {
  return (value: unknown): T | undefined => options.find(option => option === value)
}

export const track = choice('agency', 'affiliate')

type Rule<T> = readonly [parse: (value: unknown) => T | undefined, reason: string]

const idRule = [opaqueId, 'A non-empty string is required.'] as const
const amountRule = [nonnegative, 'A non-negative safe integer is required.'] as const
const textRule = [text, 'Non-blank terms are required.'] as const

const rules = {
  id: idRule,
  programme: idRule,
  track: [track, 'Choose agency or affiliate.'],
  offering: idRule,
  effectiveAt: [utc, 'Use a valid ISO UTC date or timestamp.'],
  windowDays: amountRule,
  holdDays: amountRule,
  renewalDays: amountRule,
  rateBps: amountRule,
  bounty: amountRule,
  minimum: amountRule,
  disclosure: textRule,
  precedence: [choice(...precedences), 'Choose introduction, introduction-code-link, code or first.'],
  bountyRefund: [choice('full', 'prorate'), 'Choose full or prorate.'],
  currency: [choice('USD'), 'Only USD is supported.'],
  eligibleCustomers: [choice('new', 'existing', 'any'), 'Choose new, existing or any.'],
  qualification: [choice('paid-sale'), 'Only paid-sale qualification is supported.'],
  payoutSchedule: [choice('weekly', 'monthly', 'manual'), 'Choose weekly, monthly or manual.'],
  adjustmentRule: [choice('carry-forward', 'manual-review'), 'Choose carry-forward or manual-review.'],
  promotion: textRule,
} satisfies { [K in keyof ProgrammeTerms]: Rule<ProgrammeTerms[K]> }

export const termFields = Object.keys(rules) as (keyof ProgrammeTerms)[]

export function unknownFields(input: Data, allowed: readonly string[]): Issue[] {
  return Object.keys(input)
    .filter(name => !allowed.includes(name))
    .map(name => ({ field: name, reason: 'Unsupported field.' }))
}

export function validateTerms(input: Data): { terms?: ProgrammeTerms; issues: Issue[] } {
  const issues: Issue[] = []
  const values: Data = {}
  for (const name of termFields) {
    const [parse, reason] = rules[name]
    const raw = field(input, name)
    const value = parse(name === 'currency' && raw === undefined ? 'USD' : raw)
    if (value === undefined) {
      issues.push({ field: name, reason })
    } else {
      values[name] = value
    }
  }

  const { rateBps, bounty, renewalDays } = values
  if (typeof rateBps === 'number' && typeof bounty === 'number' && (rateBps > 0) === (bounty > 0)) {
    issues.push({ field: 'rateBps/bounty', reason: 'Exactly one commission amount must be positive.' })
  }
  if (typeof bounty === 'number' && bounty > 0 && typeof renewalDays === 'number' && renewalDays > 0) {
    issues.push({ field: 'renewalDays', reason: 'A fixed bounty is limited to the first qualifying sale.' })
  }

  // Each property has passed the parser for its declared type.
  return issues.length ? { issues } : { terms: values as unknown as ProgrammeTerms, issues }
}

function hundredths(value: number): string {
  const amount = BigInt(value)
  return (amount / 100n) + '.' + (amount % 100n).toString().padStart(2, '0')
}

function usd(cents: number): string {
  return 'USD ' + hundredths(cents)
}

export function examples(terms: ProgrammeTerms) {
  const basisCents = 10_000
  if (terms.bounty > 0) {
    return [
      {
        sale: 'first', basisCents, commissionCents: terms.bounty,
        explanation: 'A qualifying ' + usd(basisCents) + ' first sale earns the ' + usd(terms.bounty) + ' bounty.',
      },
      {
        sale: 'renewal', basisCents, commissionCents: 0,
        explanation: 'The bounty applies once per qualifying entitlement.',
      },
    ]
  }

  const rate = hundredths(terms.rateBps) + '%'
  const percentage = (basis: number) => Number((BigInt(basis) * BigInt(terms.rateBps) + 5_000n) / 10_000n)
  const first = percentage(basisCents)
  const discountedBasis = 7_000
  const discounted = percentage(discountedBasis)
  const renewal = terms.renewalDays > 0 ? first : 0
  return [
    {
      sale: 'first', basisCents, commissionCents: first,
      explanation: usd(basisCents) + ' of eligible net collections × ' + rate + ' = ' + usd(first) + '.',
    },
    {
      sale: 'first-with-discount', basisCents: discountedBasis, commissionCents: discounted,
      explanation: 'After a USD 30.00 discount, ' + usd(discountedBasis) + ' × ' + rate + ' = ' + usd(discounted) + '.',
    },
    {
      sale: 'renewal', basisCents, commissionCents: renewal,
      explanation: terms.renewalDays > 0
        ? 'A qualifying ' + usd(basisCents) + ' renewal within ' + terms.renewalDays + ' days earns ' + usd(renewal) + '.'
        : 'The rate applies to the first qualifying sale only.',
    },
  ]
}
