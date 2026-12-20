import { introductionPage } from '../report/pipeline.ts'
import { pagePolicy } from './report-page.ts'

export const pipelineRead = {
  scope: 'rattan:report:pipeline',
  description: 'Company only. Find live agency introductions by original submission time (occurredAt), oldest first. ' +
    'Use data.start and optional end, inclusive UTC. Read age in whole days, native milestones, disputes and current CRM status as of the read. ' +
    'no_recorded_follow_through means no native follow-through on file. It grants no authority to act. ' +
    'Use claim.read_crm with separate permission for history. Each introduction counts as one sensitive record. ' +
    'Limit defaults to 50, maximum 100. Pass nextOffset as data.offset with the same filters and response revision. Restart on change.',
  ...pagePolicy('introduction', introductionPage),
}
