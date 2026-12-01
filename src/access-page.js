export function accessPage(state){
 const denied=state==='denied', failed=state==='unavailable'
 const title=denied?'Access denied':failed?'Sign-in unavailable':'Sign in to Pixile Control'
 const message=denied?'This Pixile Account does not have access to this workspace.':failed?'Pixile Control could not verify your session. Please try again.':'Use your authorized Pixile Account to continue.'
 const action=failed?'<a class="gate-button" href="/">Try again</a>':'<a id="login" class="gate-button" href="/api/auth/login">Sign in with Pixile Account</a>'
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Pixile Control</title><link rel="stylesheet" href="/style.css"><script src="/gate.js" defer></script></head><body class="gate"><main class="gate-card"><div class="brand"><span class="pixile-mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="pixile-wordmark">pixile.</span><b>Control</b></div><h1>${title}</h1><p>${message}</p>${action}</main></body></html>`,{status:denied?403:failed?503:200,headers:{'Content-Type':'text/html; charset=utf-8'}})
}
