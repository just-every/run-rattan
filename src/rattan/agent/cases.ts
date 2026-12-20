import { casePage } from '../actions/cases.ts'
import { pagePolicy } from './report-page.ts'

export const caseRead = {
  scope: 'rattan:handoff:cases',
  description: 'Company only. Use empty data to find retained cases first prepared by the current actor. ' +
    'Check the last prepared deadline, recorded state and planChanged. No source lookup or authority to act. ' +
    'For verify_original, reconcile the original attempt even after a plan change. Never dispatch again from this list. ' +
    'Use ordinary case IDs with the separately authorised next tool. References starting with ~ are for comparison only. ' +
    'Each returned case counts as one sensitive record. Limit defaults to 50, maximum 100. ' +
    'Pass nextOffset as data.offset with the response revision. Restart on change.',
  ...pagePolicy('handoff case', casePage),
}
