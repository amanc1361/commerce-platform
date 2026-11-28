import {publicMediaUrl} from "./media-url";
import type {Category,CategoryBrand,Product,RelatedProduct,ReviewPage} from "./types";
type PageMeta={limit:number;offset:number;total:number};export type ProductPage={items:Product[];meta:PageMeta};
function apiBase(){const configured=process.env.INTERNAL_API_URL?.trim();if(configured)return configured.replace(/\/$/,"");if(process.env.NODE_ENV!=="production")return(process.env.NEXT_PUBLIC_API_URL?.trim()||"http://localhost:8080/api/v1").replace(/\/$/,"");throw new Error("INTERNAL_API_URL تنظیم نشده است؛ نمایش داده جایگزین مجاز نیست.")}
export async function getProductPage(filters:Record<string,string>={},limit=24,offset=0):Promise<ProductPage>{const query=new URLSearchParams({limit:String(limit),offset:String(offset),view:"card",...filters});const response=await fetch(`${apiBase()}/products?${query}`,{cache:"no-store"});if(!response.ok)throw new Error(`دریافت کاتالوگ ناموفق بود (${response.status}).`);const body=await response.json();return{items:Array.isArray(body.data)?body.data:[],meta:{limit:body.meta?.limit||limit,offset:body.meta?.offset||offset,total:body.meta?.total||0}}}
export async function getProducts(filters:Record<string,string>={}):Promise<Product[]>{return(await getProductPage(filters)).items}
export async function getAllProducts(filters:Record<string,string>={}):Promise<Product[]>{const result:Product[]=[];for(let offset=0;;offset+=50){const page=await getProductPage(filters,50,offset);result.push(...page.items);if(result.length>=page.meta.total||!page.items.length)break}return result}
export async function getCategories():Promise<Category[]> {
  const response = await fetch(`${apiBase()}/categories`, {next:{revalidate:120}});
  if (!response.ok) throw new Error(`دریافت دسته‌بندی‌ها ناموفق بود (${response.status}).`);
  const body = await response.json();
  const categories: Category[] = Array.isArray(body.data) ? body.data : [];
  return categories.map(category => ({...category, image: publicMediaUrl(category.image || "")}));
}
export async function getCategoryBrands(slug:string):Promise<CategoryBrand[]>{const response=await fetch(`${apiBase()}/categories/${encodeURIComponent(slug)}/brands`,{next:{revalidate:120}});if(!response.ok)throw new Error("دریافت برندهای دسته ناموفق بود.");const body=await response.json();return Array.isArray(body.data)?body.data:[]}
export async function getProduct(slug:string):Promise<Product|undefined>{const response=await fetch(`${apiBase()}/products/${encodeURIComponent(decodeURIComponent(slug))}`,{cache:"no-store"});if(response.status===404)return undefined;if(!response.ok)throw new Error(`دریافت محصول ناموفق بود (${response.status}).`);return(await response.json()).data}
export async function getProductReviews(slug:string):Promise<ReviewPage>{const response=await fetch(`${apiBase()}/products/${encodeURIComponent(decodeURIComponent(slug))}/reviews?limit=12&offset=0`,{next:{revalidate:60}});if(!response.ok)return{items:[],summary:{count:0,average:0},limit:12,offset:0};return(await response.json()).data}
export async function getRelatedProducts(slug:string):Promise<RelatedProduct[]>{const response=await fetch(`${apiBase()}/products/${encodeURIComponent(decodeURIComponent(slug))}/related`,{cache:"no-store"});if(!response.ok)return[];const body=await response.json();return Array.isArray(body.data)?body.data:[]}

export async function getProductSitemapEntries() {
  type Entry = {slug:string; canonical:string};
  const entries: Entry[] = [];
  let after = "";
  for (;;) {
    const response = await fetch(`${apiBase()}/catalog/sitemap?after=${encodeURIComponent(after)}`, {next:{revalidate:120}});
    if (!response.ok) throw new Error("دریافت نقشه محصولات انجام نشد.");
    const {data} = await response.json() as {data:Entry[]};
    entries.push(...data);
    if (data.length < 500) return entries;
    after = data[data.length - 1].slug;
  }
}

export type FacetValue = {code:string;name:string;unit:string;value:string;count:number};
export async function getCategoryFacets(slug:string,brand:string,available:boolean,attributes:Record<string,string>):Promise<FacetValue[]> {
  const params=new URLSearchParams({...attributes,brand,available:String(available)});
  const response=await fetch(`${apiBase()}/categories/${encodeURIComponent(slug)}/facets?${params}`,{next:{revalidate:120}});
  if(!response.ok)throw new Error("دریافت فیلترهای دسته انجام نشد.");
  return (await response.json()).data;
}
