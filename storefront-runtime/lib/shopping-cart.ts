import {api, APIError} from "./api";
import {createStorefrontClient} from "./storefront-client";
import type {Cart} from "./types";

async function cartRequest<T>(path:string, init?:RequestInit) {
  try {
    return await api<T>(path,init);
  } catch (error) {
    if (!(error instanceof APIError) || error.status!==401) throw error;
    const result = await api<T>("/guest"+path,init);
    const cart = result as Cart;
    if (cart.items.length) sessionStorage.setItem("guest-cart-review",JSON.stringify(cart.items));
    else sessionStorage.removeItem("guest-cart-review");
    return result;
  }
}

// Serialize additions so simultaneous clicks share the first guest cookie.
let pending: Promise<unknown> = Promise.resolve();
export const shoppingCart = createStorefrontClient(<T>(path:string, init?:RequestInit) => {
  const next = pending.then(()=>cartRequest<T>(path,init));
  pending = next.catch(()=>undefined);
  return next;
});
