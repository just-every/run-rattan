import { type Draft, needsHold } from './draft-fields.ts'

export const firstRequest='Give your paired agent the offering page and any known terms. Ask for a preview and a private draft. Leave unknown terms open.'
export const saving='Saving a draft publishes nothing and creates no payment obligation.'

export function nextStep(draft:Draft) {
  if(!draft.unresolved.length)return '<p><small>These examples illustrate the saved proposal. Ask your paired agent for a fresh preview before relying on it.</small></p>'
  const what=needsHold(draft)?'how many days to hold commission':'which terms to change'
  return `<p>Tell your paired agent ${what}. Ask for a fresh preview and a new private draft with a new ID. Keep the original.</p>`
}
