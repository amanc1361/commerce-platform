import type { Address, Cart, Order, OrderFulfillment, Product, ProductBundle, PromotionQuote, ShippingMethod } from "@commerce/storefront-contract/commerce";

import type {StoreProfile} from "@commerce/storefront-contract/commerce";
export type {StoreProfile,StoreLink} from "@commerce/storefront-contract/commerce";

export type StorefrontRequest = <T>(path: string, init?: RequestInit) => Promise<T>;
export type NewAddress = Omit<Address, "id">;
export type PromotionInput = { code: string; shipping_method: string; address_id: string };
export type OrderInput = { wallet_rial?:number; address_id: string; shipping_method: string; promotion_code?: string; note?: string };
export type AddCartItem = { product_id?: string; variant_id?: string; quantity: number };
export type OTPChallenge = { expires_in: number; resend_after: number; development_code?: string };
export type StorefrontSession = { guest_cart_merged?:boolean; access_token: string; token_type: string; expires_in: number };

export function createStorefrontAuth(base: string, fetcher: typeof fetch = fetch, client: "admin" | "storefront" = "storefront") {
  async function post<T>(path: string, payload?: object): Promise<T> {
    const response = await fetcher(`${base.replace(/\/$/, "")}/auth/${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "X-Commerce-Client": client, ...(payload ? { "Content-Type": "application/json" } : {}) },
      ...(payload && { body: JSON.stringify(payload) }),
    });
    if (response.status === 204) return undefined as T;
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error?.message || "درخواست ورود انجام نشد.");
    return body as T;
  }
  return {
    passwordLogin: (username: string, password: string) => post<StorefrontSession>("password", { username, password }),
    requestOTP: (phone: string) => post<OTPChallenge>("otp/request", { phone }),
    verifyOTP: (phone: string, code: string) => post<StorefrontSession>("otp/verify", { phone, code }),
    refresh: () => post<StorefrontSession>("refresh"),
    logout: () => post<void>("logout"),
  };
}

export function createStorefrontClient(request: StorefrontRequest) {
  return {
    profile: () => request<StoreProfile>("/store-profile"),
    palette: () => request<string[] | null>("/storefront-palette"),
    product: (slug: string) => request<Product>(`/products/${encodeURIComponent(slug)}`),
    productBundles: (productID="") => request<ProductBundle[]>("/product-bundles?"+new URLSearchParams({product_id:productID})),
    cart: () => request<Cart>("/cart"),
    addCartItem: (item: AddCartItem) =>
      request<Cart>("/cart/items", { method: "POST", body: JSON.stringify(item) }),
    setCartQuantity: (variantId: string, quantity: number) =>
      request<Cart>(`/cart/items/${encodeURIComponent(variantId)}`, { method: "PATCH", body: JSON.stringify({ quantity }) }),
    removeCartItem: (variantId: string) =>
      request<Cart>(`/cart/items/${encodeURIComponent(variantId)}`, { method: "DELETE" }),
    addresses: () => request<Address[]>("/addresses"),
    addAddress: (address: NewAddress) =>
      request<Address>("/addresses", { method: "POST", body: JSON.stringify(address) }),
    shippingMethods: (subtotal: number, province: string, signal?: AbortSignal) => {
      const query = new URLSearchParams({ subtotal: String(subtotal), province });
      return request<ShippingMethod[]>(`/shipping-methods?${query}`, { signal });
    },
    quotePromotion: (input: PromotionInput) =>
      request<PromotionQuote>("/promotions/quote", { method: "POST", body: JSON.stringify(input) }),
    createOrder: (input: OrderInput, idempotencyKey: string) =>
      request<Order>("/orders", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(input),
      }),
    order: (id: string) => request<Order>(`/orders/${encodeURIComponent(id)}`),
    orderFulfillments: (id:string) => request<OrderFulfillment[]>(`/orders/${encodeURIComponent(id)}/fulfillments`),
  };
}
