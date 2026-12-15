import {createStorefrontAuth,createStorefrontClient} from './client';
import type {Cart} from '@commerce/storefront-contract/commerce';

export class APIError extends Error {
  constructor(message:string, public status:number, public code?:string){super(message);this.name='APIError'}
}
export const CUSTOMER_TOKEN_KEY='commerce_customer_access';
export function createBrowserStorefront(config:{baseURL?:string;fetcher?:typeof fetch;tokenKey?:string}={}){
  const base=(config.baseURL||'/api/v1').replace(/\/$/,'');
  const fetcher=config.fetcher||fetch,key=config.tokenKey||CUSTOMER_TOKEN_KEY;
  const token=()=>typeof window==='undefined'?null:sessionStorage.getItem(key);
  const save=(value:string|null)=>{if(typeof window!=='undefined'){if(value)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key)}};
  const rawAuth=createStorefrontAuth(base,fetcher,'storefront');
  let refreshing:Promise<string|null>|null=null;
  async function refresh(){
    if(!refreshing)refreshing=rawAuth.refresh().then(session=>{save(session.access_token);return session.access_token}).catch(()=>{save(null);return null}).finally(()=>{refreshing=null});
    return refreshing;
  }
  async function request<T>(path:string,init:RequestInit={},retry=true,binary=false):Promise<T>{
    if(!path.startsWith('/')||path.startsWith('//'))throw new Error('API path must be relative');
    const headers=new Headers(init.headers),access=token();
    headers.set('X-Commerce-Client','storefront');
    if(access)headers.set('Authorization','Bearer '+access);
    if(init.body && !(typeof FormData!=='undefined'&&init.body instanceof FormData)&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
    const response=await fetcher(base+path,{...init,headers,credentials:'include',cache:'no-store'});
    if(response.status===401&&retry&&!path.startsWith('/auth/')&&await refresh())return request<T>(path,init,false,binary);
    if(response.status===204)return undefined as T;
    if(response.ok&&binary)return await response.blob() as unknown as T;
    const body=await response.json().catch(()=>({}));
    if(!response.ok)throw new APIError(body.error?.message||'انجام درخواست ممکن نشد.',response.status,body.error?.code);
    return body.data as T;
  }
  let pending:Promise<unknown>=Promise.resolve();
  async function cartRequest<T>(path:string,init?:RequestInit):Promise<T>{
    try{return await request<T>(path,init)}catch(error){
      if(!(error instanceof APIError)||error.status!==401||!path.startsWith('/cart'))throw error;
      const result=await request<T>('/guest'+path,init,false);
      if(typeof window!=='undefined'){
        const cart=result as Cart;
        if(cart.items.length)sessionStorage.setItem('guest-cart-review',JSON.stringify(cart.items));else sessionStorage.removeItem('guest-cart-review');
      }
      return result;
    }
  }
  const cart=createStorefrontClient(<T>(path:string,init?:RequestInit)=>{
    const next=pending.then(()=>cartRequest<T>(path,init));pending=next.catch(()=>undefined);return next;
  });
  return {
    request,download:(path:string)=>request<Blob>(path,{},true,true),cart,storefront:createStorefrontClient(request),
    auth:{...rawAuth,
      async verifyOTP(phone:string,code:string){const session=await rawAuth.verifyOTP(phone,code);save(session.access_token);return session},
      async passwordLogin(username:string,password:string){const session=await rawAuth.passwordLogin(username,password);save(session.access_token);return session},
      async refresh(){const session=await rawAuth.refresh();save(session.access_token);return session},
      async logout(){try{await rawAuth.logout()}finally{save(null)}},
    },
    clearSession:()=>save(null),
  };
}
