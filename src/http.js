import {accessPage} from './access-page.js'
export const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Strict-Transport-Security':'max-age=31536000'}
export async function route(req,env,assets){
 const path=new URL(req.url).pathname
 let response
 if(req.method==='GET'&&path==='/api/auth/login'&&env.ORIGIN&&new URL(req.url).origin!==env.ORIGIN){
  const canonical=new URL(path,env.ORIGIN)
  canonical.search=new URL(req.url).search
  response=new Response(null,{status:303,headers:{Location:canonical.href}})
 }else if(path.startsWith('/api/')){
  response=await api(req,env)
  if(path==='/api/auth/callback'&&response.status===403)response=accessPage('denied')
 }else if(req.method==='GET'&&(path==='/'||path==='/app.js')){
  const auth=req.headers.get('cookie')?.includes('__Host-pixile=')?
    await api(new Request(new URL('/api/session',req.url),{headers:req.headers}),env):null
  if(auth?.ok)response=new Response(assets[path],{headers:{'Content-Type':path==='/'?'text/html; charset=utf-8':'text/javascript'}})
  else if(path==='/app.js')response=new Response(null,{status:auth?.status||401})
  else response=accessPage(!auth||auth.status===401?'signin':auth.status===403?'denied':'unavailable')
 }
 else if(req.method==='GET'&&Object.hasOwn(assets,path))response=new Response(assets[path],{headers:{'Content-Type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html; charset=utf-8'}})
 else response=new Response('Not found',{status:404})
 response.headers.set('Cache-Control','private, no-store')
 for(const [name,value] of Object.entries(headers))response.headers.set(name,value)
 return response
}
import {api} from './core.js'
