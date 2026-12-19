import { CommerceSections } from "@commerce/next-storefront/render";
import { commerce } from "@/lib/data";
import { installedThemes, installedTheme } from "@/lib/themes";
import { safeURL, type Template, type Context } from "@commerce/storefront-contract";
import type { Product } from "@/lib/types";
import { getCategories, origin } from "@/lib/data";
import { ProductDescription } from "./product-description";
import { AddToCart } from "./add-to-cart";
import { VariantPurchase } from "./variant-purchase";

export async function PageRenderer({template,context,product,categorySlug="",preview=false}:{template:Template;context:Context;product?:Product;categorySlug?:string;preview?:boolean}){
 const document=template.document,theme=installedTheme(document.theme);
 if(document.version!==1||!theme)throw new Error("Incompatible storefront contract or theme");
 const canBuy=product?.purchasable&&!!product.price?.amount;
 const categories=context.categories??await getCategories().catch(()=>[]);
 const purchase=product?(canBuy?product.variants?.length?<VariantPurchase product={product}/>:<AddToCart productId={product.id}/>:<p>برای قیمت و موجودی با فروشگاه تماس بگیرید.</p>):undefined;

 const schema:Record<string,unknown>={"@context":"https://schema.org","@type":product?"Product":"WebPage",name:product?.name||document.seo.title||context.store.name};
 if(product){schema.image=safeURL(product.image||"")?new URL(product.image!,origin()).href:undefined;schema.description=product.shortDescription;schema.brand=product.brand?{"@type":"Brand",name:product.brand}:undefined;schema.offers=product.price?.amount?{"@type":"Offer",price:product.price.amount,priceCurrency:"IRR",availability:`https://schema.org/${canBuy?"InStock":"OutOfStock"}`,url:new URL(`/product/${encodeURIComponent(product.slug)}`,origin()).href}:undefined}
 return <div className={`sf-theme sf-theme-${document.theme}`}><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,"\\u003c")}}/><CommerceSections commerce={commerce} template={template} themes={installedThemes} context={{...context,categories,purchase,productDescription:product?.description?<ProductDescription description={product.description}/>:undefined}} categorySlug={categorySlug} preview={preview}/></div>;
}
