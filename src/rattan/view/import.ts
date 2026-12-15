import { blank } from './balances.ts'
import { split } from './frame.ts'
const field=(name:string,title:string,attrs='',hint='')=>`<label>${title}${hint?'<small>'+hint+'</small>':''}<input required name="${name}" maxlength="100" ${attrs}></label>`
const date='type="date"'
const dollars='type="number" step=".01" min="0.01" max="999999999.99"'
const stage=(title:string,fields:string)=>`<li class="hollow"><fieldset><legend>${title}</legend><div class="fields">${fields}</div></fieldset></li>`

export function form(revision:number) {
  const fields=[
    stage('Introduction',field('agency','Introducing agency')+field('intro','Introduction reference')+field('introduced','Introduced on',date)),
    stage('Competing checkout code',field('affiliate','Competing affiliate')+field('code','Verified checkout code')),
    stage('Payment collected',field('customer','Customer reference')+field('sale','Payment reference')+field('sold','Collected on',date)+
      field('amount','Eligible collection (USD)',dollars,'After discounts, excluding tax and unrelated charges.')),
    stage('Partial refund',field('refund','Refund reference')+field('returned','Refunded on',date)+field('offset','Eligible refund (USD)',dollars)),
    stage('Programme terms',field('programme','Programme reference')+field('offering','Offering')+
      field('terms','Accepted terms reference')+field('accepted','Accepted by both partners',date)+
      field('rate','Commission (%)','type="number" min="0.01" max="100" step=".01"')+
      field('window','Attribution window (days)','type="number" min="1" max="365"'))
  ]
  return `<form id="close" method="post" action="/app/import"><input type="hidden" name="revision" value="${revision}">`+
    split(`<h1>Shadow close</h1><p class="lead">Reconcile a referral under accepted terms that give the first documented introduction priority.</p>
      <ol class="timeline steps">${fields.join('')}</ol>`,
      blank('<button>Run shadow close</button>')+`<p>Use references in place of private contact information.</p>
      <p class="notice">This estimate uses the same first-sale percentage on both tracks. It excludes renewals, hold periods and payout minimums. For other terms use the programme tools.</p>
      <a href="/app/drafts">Review programme drafts</a>`)+'</form>'
}
