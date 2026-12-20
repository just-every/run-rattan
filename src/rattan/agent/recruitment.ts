import { invitationPage } from '../report/recruitment.ts'
import { pagePolicy } from './report-page.ts'

export const recruitmentRead = {
  scope: 'rattan:report:recruitment',
  description: 'Company only. Find invited partners by inclusive UTC offer date using data.start and optional end. ' +
    'Check delivery records, recipient assent, current membership and first evidenced claims and introductions. ' +
    'Page with limit (default 50, maximum 100) and offset. Each returned offer counts as one sensitive record. ' +
    'Deduplicate partner IDs across pages. Keep the same revision when continuing.',
  ...pagePolicy('invitation', invitationPage),
}
