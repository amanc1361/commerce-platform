export type StoreLink = { label: string; href: string };

export type StoreProfile = {
  name: string;
  logo_url: string;
  gallery_image_url?: string;
  guide_image_url?: string;
  enamad_id?: string;
  enamad_code?: string;
  favicon_url: string;
  phone: string;
  email: string;
  address: string;
  social_url: string;
  seo_title: string;
  seo_description: string;
  menu_links?: StoreLink[] | null;
  announcement_text?: string;
  announcement_link_label?: string;
  announcement_link_href?: string;
  footer_mobile?: string;
  footer_landline?: string;
  footer_address?: string;
  footer_links?: StoreLink[] | null;
};


export type StockTraceLine={item:string;stock:string;name:string;sku:string;code:string;expires:string;expired:boolean;quantity:number;returned:number};
export type StockSelection=Record<string,Record<string,number>>;
export type Money = { amount: number; currency: "IRR" };
export type ProductServiceInfo = {warranty_provider?:string;warranty_months?:number;installation?:string;box_contents?:string};
export type Product = {
 kind?:"physical"|"digital"|"service";
  service_info?:ProductServiceInfo;
  id: string;
  slug: string;
  name: string;
  model?: string;
  sku?: string;
  brand?: string;
  category: string;
  image: string;
  price: Money | null;
  available: boolean;
  type: "simple" | "variable" | string;
  saleStatus: "purchasable" | "inquiry" | "unavailable" | "inactive" | "discontinued";
  stockStatus: string;
  purchasable: boolean;
  shortDescription?: string;
  description?: string;
  specifications?: { code?:string; name: string; value: string }[];
  availableUnits?: number;
  images?: { url:string; alt:string; position:number; kind?:"image"|"video"|"document"; primary?:boolean; variantId?:string; optionId?:string; attributeName?:string; optionLabel?:string }[];
  categories?: { id:string; slug:string; name:string; parentSlug?:string }[];
  attributes?: { slug:string; name:string; values:string[]; forVariation:boolean }[];
  variants?: { id:string; sku:string; title:string; attributes:Record<string,string>; saleStepGrams?:number; weightGrams?:number; availableUnits:number; purchasable:boolean; stockStatus:string; price:Money|null; regularPrice?:Money|null; image?:string }[];
  seo?: { title?:string; description?:string; canonicalUrl?:string; robots?:string; ogImage?:string };
  quality?: { score:number; status:string; missingFields:string[] };
};

export type Category = {
  seo?: Product["seo"];
  id: string;
  slug: string;
  name: string;
  description?: string;
  image?: string;
  imageSource?: "managed" | "product" | string;
  parentId?: string;
  parentSlug?: string;
  count: number;
  heroFeatured: boolean;
  heroPosition?: number;
};

export type CategoryBrand = { slug:string; name:string; count:number };

export type CartItem = { kind?:"physical"|"digital"|"service"; requires_address?:boolean; sale_step_grams?:number; variant_id:string; product_id:string; slug:string; name:string; model?:string; variant_title?:string; image:string; quantity:number; available:number; unit_price_rial:number; total_rial:number };
export type Cart = { id:string; items:CartItem[]; subtotal_rial:number; item_count:number };
export type Address = { id:string; title:string; recipient_name:string; phone:string; province:string; city:string; address:string; postal_code:string };
export type ShippingMethod = { pay_on_delivery?:boolean; code:string; title:string; description:string; price_rial:number };
export type OrderItem = { id:string; variant_id?:string; product_name:string; variant_title?:string; sku:string; unit_price_rial:number; quantity:number; line_total_rial:number };
export type Order = {shipping_pay_on_delivery?:boolean;has_fulfillments?:boolean;stock_trace?:StockTraceLine[]; wallet_rial?:number; id:string; number:number; status:string; payment_status?:string; subtotal_rial:number; shipping_rial:number; discount_rial:number; total_rial:number; shipping_method:string; tracking_code?:string; created_at:string; payment_url?:string; address?:Address; items?:OrderItem[] };
export type ProductBundle = {id:string;name:string;kind:"percent"|"fixed";value:string;min_subtotal_rial:number;max_discount_rial:number|null;product_ids:string[];product_slugs:string[]};
export type PromotionQuote = { is_bundle?:boolean; code:string; name:string; kind:"percent"|"fixed"|"free_shipping"|"none"; amount_rial:number; total_rial:number };
export type ReturnItem = { order_item_id:string; product_name:string; variant_title:string; sku:string; quantity:number; ordered_quantity:number; unit_price_rial:number };
export type Refund = { id:string; status:string; amount_rial:number; provider_reference:string; created_at:string };
export type ReturnRequest = {received_codes?:{sku:string;code:string;expires:string;quantity:number;restocked:boolean}[];stock_trace?:StockTraceLine[]; id:string; order_id:string; order_number:number; status:string; reason:string; created_at:string; items:ReturnItem[]; refunds:Refund[]; max_refundable_rial:number; customer_name?:string; customer_phone?:string };
export type Review = { id:string; product_id:string; product_slug?:string; product_name?:string; rating:number; title:string; body:string; status?:"pending"|"approved"|"rejected"; admin_reply?:string; reviewer_name?:string; verified_purchase:boolean; created_at:string; updated_at?:string };
export type ReviewPage = { items:Review[]; summary:{count:number;average:number}; limit:number; offset:number };
export type Profile = { id:string; phone:string; first_name:string; last_name:string; role:string };

export type ContentSEO = { title:string; description:string; canonical_url:string; robots:string; og_image_url:string; structured_data?:unknown };
export type ContentPage = { id:string; slug:string; title:string; body:string; status:"draft"|"published"; seo:ContentSEO };
export type Collection = { id:string; slug:string; title:string; is_active:boolean; position:number; product_ids:string[]; products?:Product[] };
export type HeroCategory = { id:string; slug:string; name:string; description:string; image_url:string; count:number };
export type HeroSlide = { id:string; title:string; eyebrow:string; description:string; desktop_image_url:string; mobile_image_url:string; image_alt:string; cta_label:string; cta_href:string; is_active:boolean; position:number; starts_at:string|null; ends_at:string|null; category_ids:string[]; categories:HeroCategory[] };
export type RedirectRule = { source_path:string; target_path:string; status_code:301|308 };
export type WishlistItem = { id:string; slug:string; name:string; model:string; image:string; price_rial:number|null; available:boolean };
export type RelatedProduct = { relation_type:"related"|"accessory"|"alternative"|"upsell"; product:Product };


export type ManualPaymentPage = {
  shipping_pay_on_delivery?:boolean;
  id: string; number: number; status: string;
  subtotal_rial: number; shipping_rial: number; discount_rial: number; total_rial: number;
  expires_at: string; can_pay: boolean; verification_pending?: boolean;
  items: Array<{ id: string; product_name: string; variant_title: string; sku: string; quantity: number; unit_price_rial: number; line_total_rial: number }>;
};
export type ManualOrderResult = { order: ManualPaymentPage; payment_link: string };

export type FulfillmentConfig={instructions?:string;mode?:"remote"|"onsite";duration_minutes?:number;download_limit?:number;access_days?:number};
export type OrderFulfillment={item_id:string;name:string;kind:"digital"|"service";quantity:number;config:FulfillmentConfig;status:"pending"|"scheduled"|"completed";scheduled_at:string|null;note:string;revision:number;access_active:boolean;paid_at:string|null;files:{id:string;name:string;size:number;downloaded:number}[]};
