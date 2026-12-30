const button=document.getElementById('copy-hash')
if(button){
  const code=document.getElementById('sha256')
  const label=button.textContent
  let clear
  button.addEventListener('click',async()=>{
    let copied=false
    try { await navigator.clipboard.writeText(code.textContent);copied=true }
    catch {
      const range=document.createRange()
      range.selectNodeContents(code)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
      try { copied=document.execCommand('copy') } catch { /* Hash remains selected for manual copying. */ }
    }
    clearTimeout(clear)
    if(copied){
      button.textContent=button.dataset.copied
      clear=setTimeout(()=>button.textContent=label,2200)
    }
  })
  button.hidden=false
}
