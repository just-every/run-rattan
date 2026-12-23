import type { Command, Data } from './model.ts'

// One approval can cover a week of sales, so a call may name them together.
// The rule stays per sale and every outcome is returned.
export const mostSales = 100

/** The sales one call names together, or nothing when it is about a single sale. */
export function namedSales(input: Data): string[] | undefined {
  if (!Object.hasOwn(input, 'saleIds')) return
  const { saleIds, ...rest } = input
  if (Object.keys(rest).length) throw new Error('Send saleIds alone. A single sale or a correction uses saleId.')
  if (!Array.isArray(saleIds) || !saleIds.length || saleIds.length > mostSales
    || saleIds.some(id => typeof id !== 'string' || !id.trim()) || new Set(saleIds).size !== saleIds.length) {
    throw new Error(`saleIds must list 1 to ${mostSales} different sale IDs.`)
  }
  return saleIds
}

async function eachSale(saleIds: string[], run: (saleId: string) => unknown) {
  const sales: Data[] = [], refused: { saleId: string; reason: string }[] = []
  // In order: each outcome is written to the one book the next sale reads.
  for (const saleId of saleIds) {
    try {
      sales.push({ saleId, ...await run(saleId) as Data })
    } catch (error) {
      // Both commands check a sale before they change the book, so a wrong one leaves nothing behind and the others go on.
      refused.push({ saleId, reason: error instanceof Error ? error.message : String(error) })
    }
  }
  if (!sales.length) throw new Error(`No sale could be handled. ${refused.map(row => `Sale ${row.saleId}: ${row.reason}`).join(' ')}`)
  return { sales, refused }
}

/** Let a command about one sale also take data.saleIds and answer { sales, refused }. */
export const manySales = (command: Command): Command => (book, input, ctx) => {
  const saleIds = namedSales(input)
  return saleIds ? eachSale(saleIds, saleId => command(book, { saleId }, ctx)) : command(book, input, ctx)
}
