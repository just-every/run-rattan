import { startLine, escape, type RunData } from '../base/run-site'
import { page, links, brand, foot } from './shell'
import { decision, refunds, balance } from './story'
import './home.css'
import './plates.css'

const actions=`<a class="r-run" href="/run">Run Rattan →</a><a href="/docs/statements#try-the-demo">Try the demo</a>`
const verdict=`Introduction comes first. Sage &amp; Finch: $15.00 outstanding after the refund. Stella Media: $0.00.`

const opening=`<section class="opening">
  <div class="pitch">${brand}<nav aria-label="Main">${links}</nav>
    <div><h1><span>Show each</span> partner <span>how they</span> <span>earned it.</span></h1>
    <p>Affiliates and agencies in one programme, with the sale, the terms and every refund behind each commission. Your AI agent records the live programme through your Run Edit Run Business; payments stay with you.</p>
    <div class="go">${actions}<a href="/docs">Read the docs</a></div>
    <p class="other">Open source alternative to <strong>Rewardful</strong>, <strong>FirstPromoter</strong> and <strong>PartnerStack</strong></p></div>
  </div>
  <div class="argument">
    <div class="crop"><div class="plate">
      <span class="said founder">I introduced<br>them on<br>March 2!</span>
      <span class="said host">They used<br>my code<br>STELLA-10!</span>
      <span class="payment">payment-408 · $100.00</span>
      <span class="stub">refund-034 · −$25.00</span>
    </div></div>
    <p class="verdict">${verdict}</p>
  </div>
</section>`

const reader=`<section class="panel reader">
  <div class="box"><h2>Even the $0.00 is on the statement.</h2><p>Each partner sees their own statement and whether their claim was credited, never anyone else's. Turn on detailed statements to show them the sale and each refund.</p></div>
  <div class="crop"><div class="plate">
    <span class="said">Fair<br>enough.</span>
    <div class="sheet"><b>Stella Media · statement</b>
      <span>Studio annual · code · Mar 12, 2026</span><strong>$0.00</strong>
      <b>not credited</b>
    </div>
  </div></div>
</section>`

const closing=`<section class="panel night">
  <div class="box"><h2>Try it on a sale you already closed.</h2>
    <p>Enter one past sale with a partial refund, and both claims under introduction-first terms. Nothing live changes and no money moves.</p>
    <div class="go">${actions}</div>
  </div>
  <div class="crop"><div class="plate">
    <span class="lift">Sage &amp; Finch · $15.00 outstanding</span>
    <span class="stack">CRM-672<br>payment-408<br>refund-034</span>
  </div></div>
</section>`

export function homeHtml(data:RunData,styles:string[]) {
  const install=`<section class="lemon"><div class="ground">
    <h2>Run it on your own computer.</h2>
    <p>Free on your own computer. Put it online with your own Cloudflare account. One line in your terminal starts it for you alone; partners sign in once it is online.</p>
    <div class="install"><code>${escape(startLine(data))}</code><button type="button" aria-live="polite">Copy</button></div>
  </div></section><script src="/copy.js" defer></script>`
  return page('Rattan · Referral commissions and partner statements',
    'See which partner earned a commission, how refunds changed it and what finance confirmed.',
    styles,`<main>${opening}${decision}${refunds}${reader}${balance}${install}${closing}</main>${foot}`,'feature')
}
