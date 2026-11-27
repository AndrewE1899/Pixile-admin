// Call only after the service has independently verified the Pixile Accounts session.
export async function requireAccess({origin,serviceId,credential,subject,sessionIssuedAt}){
 const response=await fetch(new URL('/api/v1/policy',origin),{method:'POST',redirect:'error',signal:AbortSignal.timeout(3000),headers:{authorization:'Bearer '+credential,'x-service-id':serviceId,'content-type':'application/json'},body:JSON.stringify({subject,sessionIssuedAt})})
 if(!response.ok)throw new Error('Policy service unavailable')
 const policy=await response.json()
 if(policy.allow!==true)throw new Error('Access denied')
 return policy
}
