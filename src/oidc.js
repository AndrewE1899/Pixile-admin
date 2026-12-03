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

export const pixileIdentityKey = sub => hash(JSON.stringify([issuer,sub]))

export function configured(e) {
  return Boolean(e.ORIGIN?.startsWith('https://') && e.PIXILE_CLIENT_ID && e.PIXILE_CLIENT_SECRET && e.AUDIT_KEY?.length >= 32 && e.DB)
}

export function returnPage(value, origin) {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value)) return '/'
  const url = new URL(value, origin)
  if (url.origin !== origin || url.pathname.startsWith('//') || url.pathname.startsWith('/api/')) return '/'
  return url.pathname + url.search + url.hash
}

async function providerJson(url, options = {}) {
  const stage = options.method === 'POST' ? 'token' : url.endsWith('openid-configuration') ? 'discovery' : 'jwks'
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)
  let status = 0
  try {
    const headers = new Headers(options.headers)
    headers.set('Accept','application/json')
    let target = new URL(url)
    for (let hop = 0; hop < 3; hop++) {
      const response = await fetch(target.href, {...options, headers, redirect:'manual', signal:controller.signal})
      status = response.status
      if (response.ok) return await response.json()
      if (stage === 'token' && status === 400 && (await response.json().catch(()=>null))?.error === 'invalid_grant') {
        reject(401,'The Pixile authorization code is invalid or expired')
      }
      const location = response.headers.get('location')
      if (options.method === 'POST' || ![301,302,303,307,308].includes(status) || !location) break
      const next = new URL(location,target)
      if (next.origin !== target.origin || next.username || next.password) break
      target = next
    }
  } catch (err) {
    if (err.status === 401) throw err
    console.error('Pixile OIDC upstream',stage,status,err.name)
  } finally {
    clearTimeout(timeout)
  }
  console.error('Pixile OIDC request failed',stage,status)
  reject(502,'Pixile Accounts '+stage+' is unavailable. Start sign-in again.')
}

async function discover() {
  const doc = await providerJson(issuer + '/.well-known/openid-configuration')
  if (doc.issuer !== issuer) reject(502, 'Pixile Accounts issuer mismatch')
  for (const key of ['authorization_endpoint','token_endpoint','jwks_uri']) {
    const url = new URL(doc[key])
    if (url.origin !== new URL(issuer).origin || url.username || url.password || url.hash) reject(502,'Invalid issuer metadata')
  }
  for (const [field, value] of [['response_types_supported','code'],['code_challenge_methods_supported','S256'],['token_endpoint_auth_methods_supported','client_secret_basic']]) {
    if (doc[field] && !doc[field].includes(value)) reject(502,'Required OIDC capability unavailable')
  }
  return doc
}

export async function beginLogin(req,e,q,approval=null) {
  const doc = await discover()
  const state = random(), nonce = random(), verifier = random(), binding = random()
  const current = new URL(req.url)
  const flow = {approval,nonce,verifier,binding:await hash(binding),expires:now()+300,returnTo:returnPage(current.searchParams.get('returnTo'),e.ORIGIN)}
  await q("DELETE FROM records WHERE kind='oidc-flow' AND json_extract(data,'$.expires')<=?",now()).run()
  await q("INSERT INTO records VALUES('oidc-flow',?,?)",await hash(state),JSON.stringify(flow)).run()
  const auth = new URL(doc.authorization_endpoint)
  const params = {response_type:'code',scope:'openid profile',client_id:e.PIXILE_CLIENT_ID,redirect_uri:e.ORIGIN+callbackPath,state,nonce,code_challenge_method:'S256',code_challenge:await hash(verifier)}
  if(approval)params.prompt='login'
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
    const verified = await jwtVerify(token.id_token,createLocalJWKSet(keys),{issuer,audience:e.PIXILE_CLIENT_ID,algorithms,requiredClaims:['exp','iat','sub','nonce'],clockTolerance:0})
    claims = verified.payload
  } catch { reject(401,'ID token verification failed') }
  if (claims.nonce!==flow.nonce || typeof claims.sub!=='string' || !claims.sub || claims.sub.length>128 || claims.iat>now()) reject(401,'Invalid identity claims')
  if ((Array.isArray(claims.aud)&&claims.aud.length>1 || claims.azp!==undefined) && claims.azp!==e.PIXILE_CLIENT_ID) reject(401,'Invalid authorized party')
  const identityKey = await pixileIdentityKey(claims.sub)
  if(flow.approval&&(!Number.isSafeInteger(claims.auth_time)||claims.auth_time<flow.expires-300||claims.auth_time>now()))reject(403,'Fresh owner password confirmation required')
  return {approval:flow.approval,identityKey,sub:claims.sub,authTime:claims.iat,returnTo:flow.returnTo}
}

export function completeRedirect(path,sessionCookie) {
  const response = redirect(path,sessionCookie)
  response.headers.append('set-cookie',cookieName+'='+cookieAttributes+'; Max-Age=0')
  return response
}
