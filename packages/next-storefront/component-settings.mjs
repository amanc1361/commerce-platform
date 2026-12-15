import {safeURL,bindingOptions,validateContentList} from './content-rules.mjs';
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const reserved=new Set(['__proto__','constructor','prototype','id']);
const types=['text','textarea','image','url','number','select','checkbox','list'];
function requireValue(ok,message){if(!ok)throw Error(message)}
export function validateComponentField(field,child=false){
 requireValue(object(field)&&typeof field.key==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(field.key)&&!reserved.has(field.key)&&typeof field.label==='string'&&!!field.label.trim()&&types.includes(field.type),'تعریف ورودی قابل مدیریت معتبر نیست.');
 requireValue(Object.keys(field).every(key=>['key','label','type','required','fallback','options','min','max','item_fields'].includes(key)),'گزینه ناشناخته در تعریف ورودی قالب.');
 requireValue([undefined,true,false].includes(field.required)&&[undefined,true,false].includes(field.fallback)&&[field.min,field.max].every(value=>value===undefined||Number.isSafeInteger(value))&&(field.min===undefined||field.max===undefined||field.min<=field.max),'محدودیت ورودی قالب معتبر نیست.');
 requireValue(field.options===undefined||Array.isArray(field.options)&&field.options.length<=40&&field.options.every(value=>typeof value==='string'),'گزینه‌های ورودی معتبر نیست.');
 if(field.type==='select')requireValue(field.options?.length>0,'فهرست گزینه‌ها خالی است.');
 if(field.type==='list'){
  requireValue(!child&&Array.isArray(field.item_fields)&&field.item_fields.length>0&&field.item_fields.length<=12&&(field.min===undefined||field.min>=0&&field.min<=50)&&(field.max===undefined||field.max>=0&&field.max<=50),'تعریف فهرست ورودی معتبر نیست.');
  const keys=new Set();for(const item of field.item_fields){validateComponentField(item,true);requireValue(!keys.has(item.key),'ستون تکراری در ورودی قالب.');keys.add(item.key)}
 }else requireValue(field.item_fields===undefined,'ستون‌ها فقط برای ورودی فهرست مجازند.');
 return field;
}
export function validateComponentSetting(field,raw,kind){
 validateComponentField(field);
 requireValue(['home','product','category','page'].includes(kind)&&typeof raw==='string'&&[...raw].length<=12000,'مقدار ورودی قالب معتبر نیست.');
 if(field.type==='list'){validateContentList(raw,kind,field);return raw;}
 requireValue(!field.required||!!raw.trim(),'ورودی الزامی قالب خالی است: '+field.label);
 if(raw.includes('{{')){
  requireValue(bindingOptions(kind,field.type).some(option=>raw==='{{'+option.key+'}}'),'منبع زنده ورودی معتبر نیست.');return raw;
 }
 if(['image','url'].includes(field.type))requireValue(safeURL(raw),'نشانی تصویر یا لینک معتبر نیست.');
 if(field.type==='select')requireValue(raw===''||field.options.includes(raw),'گزینه ورودی قالب معتبر نیست.');
 if(field.type==='checkbox')requireValue(['','true','false'].includes(raw),'مقدار روشن/خاموش معتبر نیست.');
 if(field.type==='number'&&raw!=='')requireValue(Number.isSafeInteger(Number(raw))&&String(Number(raw))===raw&&Number(raw)>=(field.min??0)&&Number(raw)<=(field.max??1000000),'مقدار عددی خارج از محدوده است.');
 return raw;
}
export function encodeComponentSetting(field,input,kind){
 validateComponentField(field);
 let raw;
 if(field.type==='list'){requireValue(Array.isArray(input),'پیش‌فرض فهرست باید آرایه باشد.');raw=JSON.stringify(input.map(row=>{
   requireValue(object(row)&&typeof row.id==='string'&&Object.keys(row).every(key=>key==='id'||field.item_fields.some(child=>child.key===key)),'ردیف پیش‌فرض ورودی معتبر نیست.');
   const result={id:row.id};
   for(const child of field.item_fields)result[child.key]=Object.hasOwn(row,child.key)?encodeComponentSetting(child,row[child.key],kind):'';
   return result;
  }));}
 else if(field.type==='checkbox'){requireValue(typeof input==='boolean','پیش‌فرض روشن/خاموش باید boolean باشد.');raw=String(input);}
 else if(field.type==='number'){requireValue(Number.isSafeInteger(input),'پیش‌فرض عددی باید عدد صحیح باشد.');raw=String(input);}
 else {requireValue(typeof input==='string','پیش‌فرض متنی باید رشته باشد.');raw=input;}
 return validateComponentSetting(field,raw,kind);
}
