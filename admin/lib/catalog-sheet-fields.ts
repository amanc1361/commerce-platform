import type {SheetProduct} from './catalog-sheet';
import {toLatinDigits} from './format';

export type SheetField={code:string;name:string;data_type:'text'|'number'|'boolean'|'option';options:{label:string;value:string}[]};
export function withSheetFields(products:SheetProduct[]|undefined,text:string,skuColumn:number,category:string,fields:SheetField[],mapping:Record<string,number>):{products:SheetProduct[]|undefined;error?:string}{
 if(!products)return {products};
 try{
  const rows=new Map(text.replace(/\r/g,'').replace(/\n+$/,'').split('\n').slice(1).map(line=>{const cells=line.split('\t');return [(cells[skuColumn]??'').trim().toUpperCase(),cells] as const}));
  return {products:products.map(product=>{
   let attributes:Record<string,string|number|boolean>|undefined;
   for(const variant of product.variants){
    const cells=rows.get(variant.sku);if(!cells)throw Error('سطر کد کالا پیدا نشد: '+variant.sku);
    const values:Record<string,string|number|boolean>={};
    for(const field of fields){
     const column=mapping[field.code];if(column===undefined||column<0)continue;
     const raw=(cells[column]??'').trim();if(!raw)continue;
     let value:string|number|boolean=raw;
     if(field.data_type==='number'){
      const number=toLatinDigits(raw).replace('٫','.');if(!/^-?\d{1,12}(?:\.\d{1,4})?$/.test(number))throw Error(`کد ${variant.sku}: مقدار ${field.name} عدد معتبر نیست.`);value=Number(number);
     }else if(field.data_type==='boolean'){
      const normalized=toLatinDigits(raw).toLowerCase();if(!['true','false','1','0','بله','خیر','yes','no'].includes(normalized))throw Error(`کد ${variant.sku}: مقدار ${field.name} باید بله یا خیر باشد.`);value=['true','1','بله','yes'].includes(normalized);
     }else if(field.data_type==='option'){
      const options=field.options.filter(option=>option.value===raw||option.label.toLowerCase()===raw.toLowerCase());if(options.length!==1)throw Error(`کد ${variant.sku}: گزینهٔ ${field.name} پیدا نشد یا مبهم است.`);value=options[0].value;
     }else if(raw.length>4000)throw Error(`کد ${variant.sku}: مقدار ${field.name} بیش از حد طولانی است.`);
     values[field.code]=value;
    }
    if(attributes&&JSON.stringify(attributes)!==JSON.stringify(values))throw Error(`ویژگی‌های مشترک محصول ${product.name} در ردیف‌های مدل یکسان نیستند.`);
    attributes=values;
   }
   return {...product,primary_category_id:category||undefined,attributes};
  })};
 }catch(error){return {products:undefined,error:error instanceof Error?error.message:'نگاشت مشخصات معتبر نیست.'}}
}
