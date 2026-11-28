import {createCommerceStorefront} from "@commerce/next-storefront/server";
import {reference} from "@commerce/theme-reference";
import {safeURL,value,type SectionComponent,type Product} from "@commerce/storefront-contract";
const commerce=createCommerceStorefront();
const rial=(product:Product)=>product.price?.amount?`${product.price.amount.toLocaleString("fa-IR")} ریال`:"استعلام قیمت";
export const studioProductSections:Record<string,SectionComponent>={
 "product-video":({section,context})=>{
  const src=safeURL(section.settings.src),poster=safeURL(section.settings.poster||"");
  if(!src)return null;
  return <div className="studio-video"><h2>{value(section.settings.title,context)||"معرفی ویدئویی"}</h2><video src={src} poster={poster||undefined} controls playsInline preload="none" aria-label={value(section.settings.title,context)||"ویدئوی معرفی محصول"}>مرورگر شما پخش ویدئو را پشتیبانی نمی‌کند.</video></div>;
 },
 "product-comparison":async({section,context})=>{
  if(!context.product||!section.settings.slug||section.settings.slug===context.product.slug)return null;
  let other:Product;try{other=await commerce.getProduct(section.settings.slug)}catch{return <p className="studio-product-note">محصول انتخاب‌شده برای مقایسه در دسترس نیست.</p>}
  const current=context.product;
  const left=new Map(current.specifications?.map(s=>[s.code||s.name,s])||[]),right=new Map(other.specifications?.map(s=>[s.code||s.name,s])||[]),keys=[...new Set([...left.keys(),...right.keys()])];
  return <div className="studio-comparison"><h2>{value(section.settings.title,context)||"مقایسه محصولات"}</h2><p className="studio-comparison-hint">برای دیدن هر دو محصول، جدول را به طرفین بکشید.</p><div className="studio-comparison-scroll"><table><thead><tr><th scope="col">ویژگی</th><th scope="col">{current.name}</th><th scope="col"><a href={`/product/${encodeURIComponent(other.slug)}`}>{other.name}</a></th></tr></thead><tbody><tr><th scope="row">قیمت</th><td>{rial(current)}</td><td>{rial(other)}</td></tr>{(current.brand||other.brand)&&<tr><th scope="row">برند</th><td>{current.brand||"—"}</td><td>{other.brand||"—"}</td></tr>}{keys.map(key=><tr key={key}><th scope="row">{left.get(key)?.name||right.get(key)?.name}</th><td>{left.get(key)?.value||"—"}</td><td>{right.get(key)?.value||"—"}</td></tr>)}</tbody></table></div></div>;
 },
 "product-complements":async({section,context})=>{
  if(!context.product)return null;
  const mapping:Record<string,string>={"مکمل‌ها":"accessory","مشابه‌ها":"related","جایگزین‌ها":"alternative","پیشنهاد بهتر":"upsell"};
  let related:Array<{relation_type:string;product:Product}>;
  try{related=await commerce.publicData(`/products/${encodeURIComponent(context.product.slug)}/related`)}catch{return null}
  const kind=mapping[section.settings.relation||"مکمل‌ها"],limit=Math.min(16,Math.max(1,Number(section.settings.limit)||4));
  const products=related.filter(item=>!kind||item.relation_type===kind).slice(0,limit).map(item=>item.product);if(!products.length)return null;
  const Grid=reference.sections["product-grid"];return <Grid section={section} context={{...context,products}}/>;
 }
};
