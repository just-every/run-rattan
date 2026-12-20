import { disputePage } from '../decision/disputes.ts'
import { pagePolicy } from './report-page.ts'

export const disputeRead = {
  scope: 'rattan:claim:disputes',
  description: 'Company only. Use empty data to find partner challenges to live claims, excluding billing reversals. ' +
    'Oldest first within each group, with no later recorded decision first. laterDecisionAt is evidence only. ' +
    'Never infer resolution, credit or payment. Verify history before repeating any action. ' +
    'Use data.disputeRef with separately authorised rattan.claim.explain. IDs starting with ~ are for comparison only. ' +
    'One sensitive record per returned dispute. Limit defaults to 50, maximum 100. ' +
    'Pass nextOffset as data.offset with the response revision. Restart on change.',
  ...pagePolicy('partner dispute', disputePage),
}
