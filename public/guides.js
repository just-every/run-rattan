const search=document.querySelector('#find')
const guides=[...document.querySelectorAll('[data-search]')]
function filterGuides(){
  const words=search.value.trim().toLowerCase().split(/\s+/)
  for(const item of guides)item.hidden=!words.every(word=>item.dataset.search.includes(word))
  for(const group of document.querySelectorAll('.book section'))group.hidden=!group.querySelector('a:not([hidden])')
  const count=guides.filter(a=>!a.hidden).length
  document.querySelector('.book output').textContent=search.value?count+' matching '+(count===1?'guide':'guides'):''
}
search.addEventListener('input',filterGuides)
search.addEventListener('keydown',event=>{
  if(event.key==='Enter')guides.find(a=>!a.hidden)?.focus()
  if(event.key==='Escape'){search.value='';filterGuides()}
})
filterGuides()
const refund=document.getElementById('refund')
if(refund){
  const usd=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100)
  const update=()=>{
    const net=Math.round((10000-refund.valueAsNumber*100)/5)
    document.getElementById('amount').textContent=usd(refund.valueAsNumber*100)
    document.getElementById('adjustment').textContent=usd(net-2000)
    document.getElementById('balance').textContent=usd(net)
  }
  refund.addEventListener('input',update)
  update()
}
