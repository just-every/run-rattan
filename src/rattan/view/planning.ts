import { type Draft, days, holdQuestion, needsHold, status } from './draft-fields.ts'
import { commonOffering } from './draft-economics.ts'
import { firstRequest, saving } from './draft-guidance.ts'
import { esc } from './frame.ts'
import { planningStyle } from './planning-style.ts'

function decision(drafts:readonly Draft[],showOffering:boolean) {
  const question=drafts.some(needsHold)?holdQuestion:drafts.some(d=>d.unresolved.length)?
    'Which terms still need a decision?':'Review the saved terms and examples'
  const rows=drafts.map(d=>{
    const hold=needsHold(d)&&!Object.hasOwn(d.terms,'holdDays')?'Hold period not set at save time':
      'Hold period · '+esc(days(d.terms.holdDays))+' · '+status(d)
    const extra=showOffering?esc(d.terms.offering??'Offering not set')+' · ':''
    return `<div><b>${esc(d.id)}</b><span>${extra}${hold}</span></div>`
  })
  return `<h2>${question}</h2><div class="answers">${rows.join('')}</div>`
}

export function planning(drafts:readonly Draft[]) {
  const count=drafts.length
  const offering=commonOffering(drafts)
  const title=count?offering??'Review programme drafts':'Plan your first programme'
  const guide='href="/docs/agents">Agent tools guide</a>'
  const actions=count?`<a class="primary" href="/app/drafts">Review programme drafts</a><a ${guide}`:
    `<a class="primary" ${guide}<a href="/app/drafts">Programme drafts (0)</a>`
  return `<style>${planningStyle}</style>
    <section class="planning">
      <div class="title">
        <div class="count">${count} programme draft${count===1?'':'s'} · Private to owners</div>
        <h1>${esc(title)}</h1>
      </div>
      <div>
        ${count?decision(drafts,!offering):`<p class="request">${firstRequest}</p><p>You can start before the first sale.</p>`}
        <div class="actions">${actions}</div>
        ${count?`<small>${saving}</small>`:''}
      </div>
    </section>
    <aside>
      <div><h2>Compare a past sale</h2>
        <p>Use accepted terms that give the earlier introduction priority. Bring evidence of that introduction, the competing checkout code, collection and refund.</p>
        <p>Shadow close excludes holds, renewals and payout minimums. Live balances stay unchanged.</p>
      </div>
      <a href="/app/import">Start a shadow close</a>
    </aside>`
}
