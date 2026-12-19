// Shared authoring/runtime policy. Marketing aliases must not corrupt canonical
// catalog values or replace purchase controls with configuration JSON.
const name=/^[A-Za-z_$][\w$]*$/;
const forbidden=new Set(['__proto__','constructor','prototype','__commerce']);
const pathsBySource={
 product:['id','slug','name','image','brand','shortDescription','description','price','price.amount','price.currency','priceToman','url','variants','available','availableUnits','purchasable','kind'],
 store:['name','logo_url','phone','address','email','seo_title','seo_description'],
 category:['id','slug','name','description','image','parentId','parentSlug','url'],
};
const protectedKeys=new Set(['id','slug','price','price_rial','sku','product_id','variant_id','variants','available','availableUnits','purchasable','quantity','stock','inventory','on_hand','reserved','kind','currency','name','image','brand','shortDescription','description','logo_url','phone','address','email','seo_title','seo_description']);
export function protectedProp(key){return ['product','products','store','category','categories','purchase','productDescription'].includes(key)||protectedKeys.has(key)||/^on[A-Z]/.test(key)}
export function validateDataMapping(source,mapping){
 const paths=pathsBySource[source==='products'?'product':source==='categories'?'category':source];
 if(!paths||!mapping||typeof mapping!=='object'||Array.isArray(mapping)||Object.keys(mapping).length>40)throw Error('نگاشت داده باید از منبع معتبر و حداکثر ۴۰ ستون باشد.');
 for(const [alias,origin]of Object.entries(mapping)){
  if(!name.test(alias)||forbidden.has(alias)||typeof origin!=='string'||!paths.includes(origin))throw Error('نام یا مسیر نگاشت معتبر نیست: '+alias);
  if(/^on[A-Z]/.test(alias)||protectedKeys.has(alias)&&origin!==alias&&!(alias==='price_rial'&&origin==='price.amount')&&!(alias==='currency'&&origin==='price.currency'))throw Error('دادهٔ اصلی خرید قابل جایگزینی با نگاشت نمایشی نیست: '+alias);
 }
 return mapping;
}
