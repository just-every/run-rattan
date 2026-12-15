const picker=document.querySelector('.picker select')
if(picker){
  const tabs=document.querySelector('.picker nav')
  const names=new Map([...picker.options].map(o=>[o.value,o.text]))
  const key='recentPartners'
  const recent=new Set([picker.value,...(sessionStorage.getItem(key)||'').split('&').map(decodeURIComponent)])
  const ids=[...recent].filter(id=>id&&names.has(id)).slice(0,4)
  sessionStorage.setItem(key,ids.map(encodeURIComponent).join('&'))
  for(const id of ids){
    const a=document.createElement('a')
    a.href='/app?'+new URLSearchParams({partner:id})
    a.textContent=names.get(id)
    if(id===picker.value)a.setAttribute('aria-current','page')
    tabs.append(a)
  }
}
for(const draft of document.querySelectorAll('[data-draft]')){
  const display=()=>document.querySelectorAll('[data-read="'+draft.dataset.draft+'"]').forEach(el=>el.hidden=!draft.open)
  draft.addEventListener('toggle',display)
  display()
}
function reveal(){
  if(!location.hash)return
  const el=document.getElementById(location.hash.slice(1))
  if(el instanceof HTMLDetailsElement){el.open=true;el.scrollIntoView()}
}
reveal()
window.addEventListener('hashchange',reveal)
const form=document.getElementById('close')
if(form){
  const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
  const read=key=>{
    const input=form.elements.namedItem(key)
    return input.validity.valid?BigInt(Math.round(input.valueAsNumber*100)):0n
  }
  function preview(){
    const amount=read('amount'),refund=read('offset'),rate=read('rate')
    const share=basis=>Number((basis*rate+5000n)/10000n)
    const gross=amount&&rate?share(amount):null
    const due=gross!==null&&refund&&refund<amount?share(amount-refund):null
    const totals={gross,due,adjustments:due===null?null:due-gross,paid:due===null?null:0}
    for(const out of form.querySelectorAll('[data-field]')){
      const n=totals[out.dataset.field]
      out.textContent=n===null?'—':usd.format(n/100)
    }
  }
  form.addEventListener('input',preview)
  preview()
}
for(const opener of document.querySelectorAll('[aria-haspopup="dialog"]')){
  opener.addEventListener('click',event=>{
    event.preventDefault()
    document.getElementById(opener.hash.slice(1)).showModal()
  })
}
