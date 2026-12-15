// Portable content rules shared by browser forms and Node theme validation.
const kinds=['home','product','category','page'];
const id=/^[A-Za-z0-9_-]{1,80}$/;
const isId=v=>typeof v==='string'&&id.test(v);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const length=v=>typeof v==='string'?[...v].length:Infinity;
function requireValue(ok,message){if(!ok)throw Error(message)}
const sources=[
 ['store.name','نام فروشگاه'],['store.seo_description','توضیح سئوی فروشگاه'],['store.logo_url','نشان فروشگاه','image'],
 ['product.name','نام محصول'],['product.priceToman','قیمت محصول به تومان'],['product.image','تصویر اصلی محصول','image'],
 ['product.brand','برند محصول'],['product.shortDescription','معرفی کوتاه محصول'],['product.description','توضیحات محصول'],
 ['category.name','نام دسته‌بندی'],['category.description','توضیحات دسته‌بندی'],
];
export function bindingOptions(kind,type){
 if(!kinds.includes(kind)||!['text','textarea','image'].includes(type))return [];
 return sources.filter(([key,,format='text'])=>
   (key.startsWith('store.')||key.startsWith(kind+'.'))&&format===(type==='image'?'image':'text')
 ).map(([key,label])=>({key,label}));
}
export function safeURL(value){
 if(value==='')return true;
 if(typeof value!=='string'||/[\\\r\n\t]/.test(value))return false;
 try{const u=new URL(value,'https://relative.invalid');return !u.username&&!u.password&&((value.startsWith('/')&&!value.startsWith('//'))||(u.protocol==='https:'&&value.startsWith('https://')))}catch{return false}
}
export function validateContentList(raw,kind,field){
 if(raw===''&&!field.required)return [];
 let rows;try{rows=JSON.parse(raw)}catch{throw Error('Invalid content list')}
 requireValue(Array.isArray(rows)&&rows.length>=Math.max(field.required?1:0,field.min??0)&&rows.length<=(field.max??50),'Invalid list size');
 const seen=new Set(),fields=new Map(field.item_fields.map(f=>[f.key,f]));
 for(const row of rows){
  requireValue(object(row)&&isId(row.id)&&!seen.has(row.id)&&Object.keys(row).every(key=>key==='id'||fields.has(key)),'Invalid list row');seen.add(row.id);
  for(const f of field.item_fields){const v=Object.hasOwn(row,f.key)?row[f.key]:'';requireValue(typeof v==='string'&&length(v)<=4000&&(!f.required||v.trim()),'Invalid list value');
   if(v.includes('{{')){const b=v.slice(2,-2);requireValue(v==='{{'+b+'}}'&&bindingOptions(kind,f.type).some(o=>o.key===b),'Invalid list binding');continue}
   if(['image','url'].includes(f.type))requireValue(safeURL(v),'Invalid list URL');
   if(f.type==='select')requireValue(v===''||f.options.includes(v),'Invalid list choice');
   if(f.type==='checkbox')requireValue(['','true','false'].includes(v),'Invalid list checkbox');
   if(f.type==='number'&&v!=='')requireValue(Number.isSafeInteger(Number(v))&&String(Number(v))===v&&Number(v)>=(f.min??0)&&Number(v)<=(f.max??1000000),'Invalid list number');
  }
 }
 return rows;
}

export function sameContentListSources(before,after){
 function sources(raw){
  if(raw==='')return new Map();
  let rows;try{rows=JSON.parse(raw)}catch{return null}
  if(!Array.isArray(rows))return null;
  const result=new Map(),seen=new Set();
  for(const row of rows){
   if(!object(row)||!isId(row.id)||seen.has(row.id)||Object.values(row).some(value=>typeof value!=='string'))return null;
   seen.add(row.id);for(const [key,value]of Object.entries(row))if(value.includes('{{'))result.set(row.id+'/'+key,value);
  }
  return result;
 }
 const previous=sources(before),next=sources(after);
 return !!previous&&!!next&&previous.size===next.size&&[...previous].every(([key,value])=>next.get(key)===value);
}
