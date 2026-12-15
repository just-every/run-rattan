import { blank } from './balances.ts'
import { split } from './frame.ts'
import { firstRequest, saving } from './draft-guidance.ts'

export function planning(count:number){
  const stages=[
    ['Introduction','The introducing agency, its CRM reference and date.'],
    ['Competing checkout code','The affiliate and the code used at checkout.'],
    ['Payment collected','The amount after discounts, without tax.'],
    ['Partial refund','The portion returned to the customer.'],
    ['Statement','Prepared under the accepted terms, introduction first.']
  ]
  return split(`<h1>Your first statement</h1>
    <p class="lead">Bring an introduction, competing checkout code, collection and refund. Compare credit without moving money.</p>
    <p class="notice">Under a 20% agreement, a $100.00 sale and a $25.00 refund leave $15.00 for the agency and $0.00 for the competing affiliate.</p>
    <ol class="timeline steps">${stages.map(([title,help])=>`<li class="hollow"><div class="event"><div><h3>${title}</h3><p>${help}</p></div></div></li>`).join('')}</ol>`,
    blank('<a class="button" href="/app/import">Start a shadow close</a>')+`
    <p><a href="/docs/agents">Agent tools and partner invitations</a></p>
    <details><summary>${count?'Review programme drafts':'Plan your first programme'}</summary>
    <div class="detail"><p>${count?saving:firstRequest}</p><a href="/app/drafts">Programme drafts (${count})</a></div></details>`)
}
