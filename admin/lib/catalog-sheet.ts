import {parseToman,parseCatalogNumber} from "./catalog-money";

export const sheetColumns = [
  ["نام محصول", "نام کالا", "نام", "name", "product"],
  ["کد کالا", "کد محصول", "کد", "sku"],
  ["قیمت", "قیمت فروش", "price"],
  ["موجودی", "تعداد", "stock", "quantity"],
  ["کد گروه", "کد مشترک", "group", "parent_sku"],
  ["نام مدل", "عنوان مدل", "variant"],
  ["رنگ", "color"],
  ["سایز", "اندازه", "size"],
];

type ModelRow={color?:string;size?:string;sku:string;title:string;sheet_row:number;is_active:boolean;price_rial:number;on_hand:number};
export type SheetProduct={name:string;external_id:string;slug:string;state:"draft";variants:ModelRow[];primary_category_id?:string;attributes?:Record<string,string|number|boolean>};

export function prepareCatalogSheet(text:string, factor:number, indexes:number[],multi=false,update=false) {
  const [header,...lines] = text.replace(/\r/g,"").replace(/\n+$/,"").split("\n");
  const headings = header.split("\t").map(cell=>cell.trim().toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک"));

  if (!lines.length || (update?indexes.slice(1,4):indexes.slice(0,multi?6:4)).includes(-1) || headings.length<(update?3:4) || new Set(indexes.filter(n=>n>=0)).size!==indexes.filter(n=>n>=0).length)
    return {error:"یک سطر عنوان و حداقل یک محصول لازم است. برای هر مشخصه یک ستون متفاوت انتخاب کنید."};
  if (lines.length>1000) return {error:"در هر نوبت تا ۱۰۰۰ ردیف وارد کنید."};
  const seen = new Set<string>();
  const simple=new Set<string>();
  const grouped=new Map<string,SheetProduct>();
  for (const [i,line] of lines.entries()) {
    const cells=line.split("\t");
    const [name,code,amount,quantity,group="",model="",color="",size=""]=indexes.map(index=>cells[index]?.trim() ?? "");
    if([...color].length>80||[...size].length>80)return {error:"رنگ و سایز هر ردیف حداکثر ۸۰ حرف هستند."};
    const sku=update?code:code.toUpperCase();
    const price=factor===10?parseToman(amount):parseCatalogNumber(amount);
    const stock=parseCatalogNumber(quantity);
    const row="سطر "+(i+2).toLocaleString("fa-IR")+" — ";
    if (cells.length!==headings.length || (!name&&!update)) return {error:row+"نام و تعداد ستون‌ها را بررسی کنید."};
    if (!(update?/^[A-Za-z0-9_-]+$/:/^[A-Z0-9]+(?:[-_][A-Z0-9]+)*$/).test(sku)) return {error:row+"کد کالا باید با حروف انگلیسی یا عدد نوشته شود."};
    if (seen.has(sku)) return {error:row+"کد کالا تکراری است."};
    if (!price) return {error:row+"قیمت مثبت وارد کنید؛ تومان حداکثر یک رقم اعشار و ریال عدد صحیح می‌پذیرد."};
    if (stock===null) return {error:row+"تعداد را با عدد صحیح صفر یا بیشتر وارد کنید."};
    seen.add(sku);
    if(Boolean(group)!==Boolean(model)) return {error:row+"کد گروه و نام مدل را با هم بنویسید یا برای کالای ساده هر دو را خالی بگذارید."};
    const key=group.toUpperCase()||sku;
    if(!update&&!/^[A-Z0-9]+(?:[-_][A-Z0-9]+)*$/.test(key))return {error:row+"کد گروه را با حروف انگلیسی یا عدد بنویسید."};
    const existing=grouped.get(key);
    if(existing&&(!group||simple.has(key)))
      return {error:row+"کد گروه با کد کالای ساده یکسان است."};
    if(existing&&existing.name!==name)return {error:row+"نام محصول برای این کد گروه متفاوت است."};
    if(existing?.variants.some(v=>v.title.toLowerCase()===model.toLowerCase()))return {error:row+"نام مدل در همین محصول تکراری است."};
    const product:SheetProduct=existing??{name:name||sku,external_id:key,slug:"item-"+key.toLowerCase().replaceAll("_","-u-"),state:"draft",variants:[]};
    product.variants.push({color,size,sku,title:model||"پیش‌فرض",is_active:true,price_rial:price,on_hand:stock,sheet_row:i+2});
    if(!group)simple.add(key);
    grouped.set(key,product);
  }
  return {products:Array.from(grouped.values())};
}

