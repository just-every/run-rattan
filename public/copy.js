const button=document.querySelector('.install button')
let reset
button.addEventListener('click',async()=>{
  clearTimeout(reset)
  try {
    await navigator.clipboard.writeText(button.previousElementSibling.textContent)
    button.textContent='Copied'
  } catch {
    const range=document.createRange()
    range.selectNodeContents(button.previousElementSibling)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    button.textContent='Copy manually'
  }
  reset=setTimeout(()=>button.textContent='Copy',3500)
})
