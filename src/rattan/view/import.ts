const field=(name:string,title:string,attrs='',hint='')=>`<label>${title}${hint?'<small>'+hint+'</small>':''}<input required name="${name}" maxlength="100" ${attrs}></label>`
const date='type="date"'
const dollars='type="number" step=".01" min="0.01" max="100000000"'
export function form(revision:number) {
  return `<section class="narrow intake"><div class="eyebrow">Shadow close</div><h1>Reconcile a referral</h1>
  <p>Compare a past sale under accepted terms that give the first documented introduction priority. Bring the introduction, competing checkout code, collection and refund. Live balances stay unchanged.</p>
  <div class="note">This calculation uses the same first-sale percentage on both tracks. It excludes renewals, hold periods and payout minimums. For other terms use the programme tools.<br>
    <a href="/app/drafts">Review programme drafts</a></div>
  <form method="post" action="/app/import"><input type="hidden" name="revision" value="${revision}">
  <fieldset><legend>Programme terms</legend><div class="fields">
  ${field('programme','Programme reference')}${field('offering','Offering')}
  ${field('terms','Accepted terms reference')}${field('accepted','Accepted by both partners',date)}
  ${field('rate','Commission (%)','type="number" min="0.01" max="100" step=".01"')}
  ${field('window','Attribution window (days)','type="number" min="1" max="365"')}
  </div></fieldset>
  <fieldset><legend>Competing claims</legend><div class="fields">
  ${field('customer','Customer reference','','Use a stable ID, without contact details.')}${field('agency','Introducing agency')}
  ${field('intro','Introduction reference')}${field('introduced','Introduced on',date)}
  ${field('affiliate','Competing affiliate')}${field('code','Verified checkout code')}
  </div></fieldset>
  <fieldset><legend>Collected revenue</legend><div class="fields">
  ${field('sale','Payment reference')}${field('sold','Collected on',date)}
  ${field('amount','Eligible collection (USD)',dollars,'Exclude tax and unrelated charges.')}
  ${field('refund','Refund reference')}${field('returned','Refunded on',date)}
  ${field('offset','Eligible refund (USD)',dollars)}
  </div></fieldset>
  <button>Reconcile statement</button></form></section>`
}
