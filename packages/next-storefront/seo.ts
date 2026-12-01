import type {Metadata} from 'next';
import type {Product} from '@commerce/storefront-contract/commerce';
export function productMetadata(product:Product):Metadata {
  const canonical=product.seo?.canonicalUrl||`/product/${encodeURIComponent(product.slug)}`;
  return {title:product.seo?.title||product.name,description:product.seo?.description||product.shortDescription,
    alternates:{canonical},robots:product.seo?.robots,
    openGraph:{title:product.seo?.title||product.name,description:product.seo?.description||product.shortDescription,
      images:product.seo?.ogImage||product.image?[product.seo?.ogImage||product.image]:[]}};
}
export function productJSONLD(product:Product,origin:string){
  const result:Record<string,unknown>={'@context':'https://schema.org','@type':'Product',name:product.name,
    description:product.shortDescription,sku:product.sku};
  if(product.image)result.image=new URL(product.image,origin).href;
  if(product.brand)result.brand={'@type':'Brand',name:product.brand};
  if(product.price&&product.price.amount>0)result.offers={'@type':'Offer',price:product.price.amount,
    priceCurrency:product.price.currency,availability:`https://schema.org/${product.purchasable?'InStock':'OutOfStock'}`,
    url:new URL(`/product/${encodeURIComponent(product.slug)}`,origin).href};
  return result;
}
export function serializeJSONLD(value:unknown){return JSON.stringify(value).replace(/</g,'\\u003c')}
