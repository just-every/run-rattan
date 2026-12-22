import type { Book } from '../model.ts'

/** One amount recorded in error. The amount it replaced stays with the receipt. */
export type Correction = {
  fromCents: number
  cents: number
  reason: string
  evidence: string
  actor: string
  correctedAt: string
}

/** Earlier amounts of each corrected fact. A corrected fact at zero cents is withdrawn. */
export function correctedAmounts(book: Book): Map<string, number[]> {
  const amounts = new Map<string, number[]>()
  const mapped = book.extra.billing?.[0]?.mapped
  if (!Array.isArray(mapped)) return amounts
  for (const { fact, corrections } of mapped as { fact: { id: string }; corrections?: Correction[] }[]) {
    if (corrections?.length) amounts.set(fact.id, corrections.map(row => row.fromCents))
  }
  return amounts
}
