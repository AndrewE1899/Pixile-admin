// Opt-in deployment check. Only stage outcomes are retained. The unissued code cannot create a session.
import {issuer} from './oidc.js'
export async function checkProvider(e) {
 const key=e.PIXILE_OIDC_CHECK
 if (!key) return
 const claimed=await e.DB.prepare("INSERT OR IGNORE INTO records VALUES('oidc-check',?,?)").bind(key,'{}').run()
 if(!claimed.meta?.changes)return
 const result={}
 const call=async(stage,url,options={})=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000)
  try {
   const r=await fetch(url,{...options,redirect:'manual',signal:controller.signal})
   result[stage]=r.status
   return await r.json().catch(()=>null)
  }catch(err){result[stage]=err.name;return null}
  finally{clearTimeout(timeout)}
 }
 try{
  const doc=await call('discovery',issuer+'/.well-known/openid-configuration')
  if(doc?.issuer===issuer&&doc.jwks_uri===issuer+'/jwks'&&doc.token_endpoint===issuer+'/token'){
   const keys=await call('jwks',doc.jwks_uri)
   result.signingKeyAvailable=keys?.keys?.some(k=>k.kty==='RSA'&&k.n&&k.e)===true
   const encode=v=>new URLSearchParams({v}).toString().slice(2)
   const body=new URLSearchParams({grant_type:'authorization_code',code:crypto.randomUUID()+crypto.randomUUID(),code_verifier:crypto.randomUUID()+crypto.randomUUID(),redirect_uri:e.ORIGIN+'/api/auth/callback'})
   const reply=await call('token',doc.token_endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',authorization:'Basic '+btoa(encode(e.PIXILE_CLIENT_ID)+':'+encode(e.PIXILE_CLIENT_SECRET))},body})
   result.tokenResult=['invalid_grant','invalid_request','invalid_client'].includes(reply?.error)?reply.error:'unexpected'
  }
 }finally{await e.DB.prepare("UPDATE records SET data=? WHERE kind='oidc-check' AND id=?").bind(JSON.stringify(result),key).run()}
}
