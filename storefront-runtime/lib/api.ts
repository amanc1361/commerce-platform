import {createBrowserStorefront} from '@commerce/next-storefront/browser';
export {APIError} from '@commerce/next-storefront/browser';
import {APIError} from '@commerce/next-storefront/browser';
export const commerceBrowser=createBrowserStorefront({baseURL:process.env.NEXT_PUBLIC_API_URL||'/api/v1'});
export const storefrontAuth=commerceBrowser.auth;
export const api=commerceBrowser.request;
export function requireLogin(error:unknown,returnTo:string){if(error instanceof APIError&&error.status===401){location.href=`/account?return=${encodeURIComponent(returnTo)}`;return true}return false}
