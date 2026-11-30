import {base64url, createLocalJWKSet, jwtVerify} from 'jose'

export const issuer = 'https://accounts.pixile.co/pixile'
export const loginPath = '/api/auth/login'
export const callbackPath = '/api/auth/callback'
const cookieName = '__Host-pixile-flow'
const cookieAttributes = '; Path=/; Secure; HttpOnly; SameSite=Lax'
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)))
const now = () => Math.floor(Date.now() / 1000)
const bytes = value => new TextEncoder().encode(value)
const hash = async value => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(value))))
const reject = (status, message) => { throw Object.assign(new Error(message), {status}) }
const formEncode = value => new URLSearchParams({v:value}).toString().slice(2)
const redirect = (location, cookie) => new Response(null, {status:303, headers:{location,'cache-control':'no-store','set-cookie':cookie}})

export function configured(e) {
  return Boolean(e.ORIGIN?.startsWith('https://') && e.PIXILE_CLIENT_ID && e.PIXILE_CLIENT_SECRET && e.AUDIT_KEY?.length >= 32 && e.DB)
}

export function returnPage(value, origin) {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value)) return '/'
  const url = new URL(value, origin)
  if (url.origin !== origin || url.pathname.startsWith('//') || url.pathname.startsWith('/api/')) return '/'
  return url.pathname + url.search + url.hash
}

async function providerJson(url, options) {
  let response
  try {
    response = await fetch(url, {...options, redirect:'error', signal:AbortSignal.timeout(8000)})
    if (response.ok) return await response.json()
  } catch {}
  reject(502, 'Pixile Accounts could not complete this request. Start sign-in again.')
}

async function discover() {
  const doc = await providerJson(issuer + '/.well-known/openid-configuration')
  if (doc.issuer !== issuer) reject(502, 'Pixile Accounts issuer mismatch')
  for (const key of ['authorization_endpoint','token_endpoint','jwks_uri']) {
    const url = new URL(doc[key])
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) reject(502,'Invalid issuer metadata')
  }
  for (const [field, value] of [['response_types_supported','code'],['code_challenge_methods_supported','S256'],['token_endpoint_auth_methods_supported','client_secret_basic']]) {
    if (doc[field] && !doc[field].includes(value)) reject(502,'Required OIDC capability unavailable')
  }
  return doc
}

export async function beginLogin(req,e,q) {
  const doc = await discover()
  const state = random(), nonce = random(), verifier = random(), binding = random()
  const current = new URL(req.url)
  const flow = {nonce,verifier,binding:await hash(binding),expires:now()+300,returnTo:returnPage(current.searchParams.get('returnTo'),e.ORIGIN)}
  await q("DELETE FROM records WHERE kind='oidc-flow' AND json_extract(data,'$.expires')<=?",now()).run()
  await q("INSERT INTO records VALUES('oidc-flow',?,?)",await hash(state),JSON.stringify(flow)).run()
  const auth = new URL(doc.authorization_endpoint)
  const params = {response_type:'code',scope:'openid profile',client_id:e.PIXILE_CLIENT_ID,redirect_uri:e.ORIGIN+callbackPath,state,nonce,code_challenge_method:'S256',code_challenge:await hash(verifier),max_age:'300',claims:JSON.stringify({id_token:{auth_time:{essential:true},amr:{essential:true}}})}
  for (const [key,value] of Object.entries(params)) auth.searchParams.set(key,value)
  return redirect(auth.href,cookieName+'='+binding+cookieAttributes+'; Max-Age=300')
}

export async function finishLogin(req,e,q) {
  const params = new URL(req.url).searchParams
  const binding = req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-pixile-flow=([\w-]{43})(?:;|$)/)?.[1]
  if (!binding || params.getAll('state').length!==1) reject(400,'Sign-in expired or browser state missing')
  const flowRow = await q("DELETE FROM records WHERE kind='oidc-flow' AND id=? AND json_extract(data,'$.binding')=? AND json_extract(data,'$.expires')>? RETURNING data",await hash(params.get('state')),await hash(binding),now()).first()
  if (!flowRow) reject(400,'Sign-in expired or already used')
  if (params.has('error') || params.getAll('code').length!==1 || !params.get('code') || (params.has('iss') && params.get('iss')!==issuer)) reject(401,'Pixile Accounts sign-in was unsuccessful')
  const flow = JSON.parse(flowRow.data), doc = await discover()
  const basic = btoa(formEncode(e.PIXILE_CLIENT_ID)+':'+formEncode(e.PIXILE_CLIENT_SECRET))
  const token = await providerJson(doc.token_endpoint,{method:'POST',headers:{authorization:'Basic '+basic,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:params.get('code'),redirect_uri:e.ORIGIN+callbackPath,code_verifier:flow.verifier})})
  const keys = await providerJson(doc.jwks_uri)
  let claims
  try {
    const algorithms = ['RS256','PS256','ES256','EdDSA'].filter(a=>(doc.id_token_signing_alg_values_supported||['RS256']).includes(a))
    const verified = await jwtVerify(token.id_token,createLocalJWKSet(keys),{issuer,audience:e.PIXILE_CLIENT_ID,algorithms,requiredClaims:['exp','iat','sub','nonce','auth_time'],clockTolerance:0})
    claims = verified.payload
  } catch { reject(401,'ID token verification failed') }
  if (claims.nonce!==flow.nonce || typeof claims.sub!=='string' || !claims.sub || claims.sub.length>128 || claims.iat>now() || !Number.isInteger(claims.auth_time) || claims.auth_time>now() || now()-claims.auth_time>300) reject(401,'Fresh verified identity required')
  if ((Array.isArray(claims.aud)&&claims.aud.length>1 || claims.azp!==undefined) && claims.azp!==e.PIXILE_CLIENT_ID) reject(401,'Invalid authorized party')
  if (!Array.isArray(claims.amr) || !claims.amr.some(v=>['mfa','passkey'].includes(v))) reject(403,'Verified administrative MFA or passkey required')
  const identityKey = await hash(JSON.stringify([issuer,claims.sub]))
  return {identityKey,sub:claims.sub,authTime:claims.auth_time,returnTo:flow.returnTo}
}

export function completeRedirect(path,sessionCookie) {
  const response = redirect(path,sessionCookie)
  response.headers.append('set-cookie',cookieName+'='+cookieAttributes+'; Max-Age=0')
  return response
}
