const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080/api/v1";
export class APIError extends Error { constructor(message:string,public status:number){super(message)} }
type TokenResponse={access_token:string};
let refreshPromise:Promise<string|null>|null=null;
async function refreshAccessToken(){
  if(refreshPromise)return refreshPromise;
  refreshPromise=(async()=>{
    const response=await fetch(`${API_URL}/auth/refresh`,{method:"POST",credentials:"include"});
    if(!response.ok)return null;
    const body=await response.json() as TokenResponse;
    if(body.access_token&&typeof window!=="undefined")sessionStorage.setItem("dysonkala_access",body.access_token);
    return body.access_token||null;
  })().finally(()=>{refreshPromise=null});
  return refreshPromise;
}
async function request<T>(path:string,init:RequestInit,allowRefresh:boolean):Promise<T>{const token=typeof window!=="undefined"?sessionStorage.getItem("dysonkala_access"):null;const isForm=typeof FormData!=="undefined"&&init.body instanceof FormData;const response=await fetch(`${API_URL}${path}`,{...init,credentials:"include",headers:{...(init.body&&!isForm?{"Content-Type":"application/json"}:{}),...(token?{Authorization:`Bearer ${token}`}:{ }),...init.headers}});if(response.status===401&&allowRefresh&&path!=="/auth/refresh"&&await refreshAccessToken())return request<T>(path,init,false);if(response.status===204)return undefined as T;const body=await response.json().catch(()=>({}));if(!response.ok)throw new APIError(body.error?.message||"انجام درخواست ممکن نشد.",response.status);return body.data as T}
export async function api<T>(path:string,init:RequestInit={}):Promise<T>{return request<T>(path,init,true)}
export function requireLogin(error:unknown,returnTo:string){if(error instanceof APIError&&error.status===401){location.href=`/حساب?return=${encodeURIComponent(returnTo)}`;return true}return false}
