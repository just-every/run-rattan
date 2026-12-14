// These are three separate examples. The sale, partner balance and draft terms share no state.
export const story = `
<main>

  <section class="hero" id="opening">
    <div>
      <h1>Who earned the<br>commission?</h1>
      <p>
        <span class="wide">Under this agreement, the agency’s introduction takes priority over the affiliate’s checkout code.</span>
        <span class="short">This agreement gives the agency’s introduction priority over the affiliate’s code.</span>
      </p>
    </div>
    <dl class="partners" aria-label="Competing claims">
      <div class="partner"><dt>Introducing agency</dt><dd>Sage &amp; Finch</dd></div>
      <div class="partner"><dt>Competing affiliate</dt><dd>Stella Media</dd></div>
    </dl>
  </section>
  <div class="summary">
    <p>
      <span class="wide">Past sale · At 20%, a $100 sale earned $20 in commission. A $25 refund cut it by $5.</span>
      <span class="short">Past sale · $100 at 20% earned $20.<br>A $25 refund cut that by $5.</span>
    </p>
    <mark class="highlight">
      <span class="wide">The agency’s 20% commission now comes to $15.</span>
      <span class="short">That left $75 of the sale.<br>At 20%, the agency earned&nbsp;$15.</span>
    </mark>
    <p class="note">This balance is separate from live obligations. <br class="short">No money moves.</p>
  </div>

  <section class="claims" id="claims">
    <h2>
      <span class="wide">Both claims stay on the record</span>
      <span class="short">Two claims, one sale</span>
    </h2>
    <p>
      <span class="wide">Sage &amp; Finch introduced the customer on March 2. The customer used Stella Media’s code on March 12. Open the sale in Rattan to see both references and the terms that gave Sage &amp; Finch the credit. <strong>Stella Media earned $0 on this sale.</strong></span>
      <span class="short">Sage &amp; Finch introduced the customer. Stella Media’s code appeared at checkout. Rattan shows both claims. <strong>Stella Media earned $0 on this sale.</strong></span>
    </p>
    <div class="details" role="group" aria-label="How you earned it">
      <h3>How you earned it</h3>
      <p class="wide">Studio annual · payment-408</p>
      <dl>
        <div><dt>Credited introduction</dt><dd>Sage &amp; Finch · Mar 2, 2026 · CRM-672</dd></div>
        <div><dt>Considered code</dt><dd>Stella Media · Mar 12, 2026 · STELLA-10</dd></div>
        <div class="wide"><dt>Terms US referral agreement v3</dt><dd>20% of net collections</dd></div>
      </dl>
    </div>
  </section>

  <section class="refund" id="refund">
    <h2>
      <span class="wide">What changed after the refund?</span>
      <span class="short">After the refund</span>
    </h2>
    <p>
      <span class="wide">The refund brought the sale down to $75. The agency’s 20% commission now comes to $15.</span>
      <span class="short">That left $75 of the sale. At 20%, the agency earned&nbsp;$15.</span>
    </p>
    <div class="balances" role="group" aria-label="Sage &amp; Finch historical statement">
      <h3>Sage &amp; Finch</h3>
      <dl>
        <div><dt>Outstanding balance</dt><dd>$15.00</dd></div>
        <div><dt>Gross commission</dt><dd>$20.00</dd></div>
        <div><dt>Adjustments</dt><dd>-$5.00</dd></div>
        <div><dt>Recorded settlements</dt><dd>$0.00</dd></div>
      </dl>
    </div>
    <div class="ledger">
      <article>
        <dl>
          <div><dt>sale · Mar 12, 2026 · $100.00 basis</dt><dd>$20.00</dd></div>
        </dl>
        <p>Collected revenue · payment-408</p>
      </article>
      <article>
        <dl>
          <div><dt>refund · Mar 15, 2026 · -$25.00 basis</dt><dd>-$5.00</dd></div>
        </dl>
        <p>Succeeded refund · refund-034</p>
      </article>
    </div>
  </section>

  <section class="hold" id="hold">
    <h2>
      <span class="wide">What does “On hold” mean?</span>
      <span class="short">What’s on hold?</span>
    </h2>
    <p>
      <span class="wide">On a different partner’s statement, $20 of the $35 earned is still in its waiting period. Finance has confirmed $10 as settled. Another $5 is unconfirmed. The $25 outstanding includes the $20 on hold.</span>
      <span class="short">Another partner earned $35. Of that, $20 is still in its waiting period. Only $10 is confirmed settled. The other $5 is unconfirmed.</span>
    </p>
    <div class="balances" role="group" aria-label="Agency A partner statement">
      <h3>Agency A</h3>
      <dl>
        <div><dt>Outstanding · USD</dt><dd>$25.00</dd></div>
        <div><dt>Earned</dt><dd>$35.00</dd></div>
        <div><dt>On hold</dt><dd>$20.00</dd></div>
      </dl>
    </div>
    <p class="settled">
      <span class="wide">Rattan counts a payment against the balance once you record it as settled. Your finance system handles payment.</span>
      <span class="short">The $25 includes the hold. Finance handles payment.</span>
    </p>
  </section>

  <section class="proposal" id="drafts">
    <h2>
      <span class="wide">Did the proposal include a hold?</span>
      <span class="short">Check the proposed hold</span>
    </h2>
    <p>
      <span class="wide">Check the proposed terms in a private draft. “Not&nbsp;set” leaves the question open. “0&nbsp;days” means the proposal adds no waiting time. Saving a draft creates no payment obligation.</span>
      <span class="short">“Not&nbsp;set” leaves it open. “0&nbsp;days” adds no waiting time. A private draft creates no payment obligation.</span>
    </p>
    <div class="drafts" role="group" aria-label="Private programme drafts">
      <h3 class="wide">Programme drafts</h3>
      <dl>
        <div><dt>cedar-b · Hold period</dt><dd>Not set</dd></div>
        <div><dt>cedar-a · Hold period</dt><dd>0 days</dd></div>
      </dl>
    </div>
  </section>

  <section class="check" id="close">
    <h2>Check a sale you know</h2>
    <p>
      <span class="wide">Bring the agreed terms, introduction, checkout code, sale and partial refund. Compare the result with your records while your live balances stay unchanged.</span>
      <span class="short">Compare the introduction, code, sale and refund under the agreed terms. Live balances stay unchanged.</span>
    </p>
  </section>
</main>`
