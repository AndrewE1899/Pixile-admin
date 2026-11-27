export const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Strict-Transport-Security':'max-age=31536000'}
export async function route(req,env,assets){
 const path=new URL(req.url).pathname
 let response
 if(path.startsWith('/api/'))response=await api(req,env)
 else if(req.method==='GET'&&Object.hasOwn(assets,path))response=new Response(assets[path],{headers:{'Content-Type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html; charset=utf-8'}})
 else response=new Response('Not found',{status:404})
 for(const [name,value] of Object.entries(headers))response.headers.set(name,value)
 return response
}
import {api} from './core.js'
