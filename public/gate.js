const login=document.querySelector('#login')
if(login){
 const destination=new URL(login.href)
 if(location.pathname==='/')destination.searchParams.set('returnTo','/'+location.search+location.hash)
 login.href=destination.href
}
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()})
