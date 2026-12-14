"use client";

import {useState} from "react";
import {api} from "@/lib/api";
import {parseCatalogNumber} from "./catalog-number";

const columns = [
  ["نام محصول", "نام کالا", "نام", "name", "product"],
  ["کد کالا", "کد محصول", "کد", "sku"],
  ["قیمت", "قیمت فروش", "price"],
  ["موجودی", "تعداد", "stock", "quantity"],
  ["کد گروه", "کد مشترک", "group", "parent_sku"],
  ["نام مدل", "عنوان مدل", "variant"],
];

type ModelRow={sku:string;title:string;sheet_row:number;is_active:boolean;price_rial:number;on_hand:number};
type SheetProduct={name:string;external_id:string;slug:string;state:"draft";variants:ModelRow[]};

function prepare(text:string, factor:number, indexes:number[]) {
  const [header,...lines] = text.replace(/\r/g,"").replace(/\n+$/,"").split("\n");
  const headings = header.split("\t").map(cell=>cell.trim().toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک"));

  if (!lines.length || indexes.includes(-1) || headings.length<4 || new Set(indexes).size!==indexes.length)
    return {error:"یک سطر عنوان و حداقل یک محصول لازم است. برای هر مشخصه یک ستون متفاوت انتخاب کنید."};
  if (lines.length>1000) return {error:"در هر نوبت تا ۱۰۰۰ ردیف وارد کنید."};
  const seen = new Set<string>();
  const simple=new Set<string>();
  const grouped=new Map<string,SheetProduct>();
  for (const [i,line] of lines.entries()) {
    const cells=line.split("\t");
    const [name,code,amount,quantity,group="",model=""]=indexes.map(index=>cells[index]?.trim() ?? "");
    const sku=code.toUpperCase();
    const price=parseCatalogNumber(amount,factor);
    const stock=parseCatalogNumber(quantity);
    const row="سطر "+(i+2).toLocaleString("fa-IR")+" — ";
    if (cells.length!==headings.length || !name) return {error:row+"نام و تعداد ستون‌ها را بررسی کنید."};
    if (!/^[A-Z0-9]+(?:[-_][A-Z0-9]+)*$/.test(sku)) return {error:row+"کد کالا باید با حروف انگلیسی یا عدد نوشته شود."};
    if (seen.has(sku)) return {error:row+"کد کالا تکراری است."};
    if (!price) return {error:row+"قیمت را به صورت عدد صحیح مثبت وارد کنید."};
    if (stock===null) return {error:row+"تعداد را با عدد صحیح صفر یا بیشتر وارد کنید."};
    seen.add(sku);
    if(Boolean(group)!==Boolean(model)) return {error:row+"کد گروه و نام مدل را با هم بنویسید یا برای کالای ساده هر دو را خالی بگذارید."};
    const key=group.toUpperCase()||sku;
    if(!/^[A-Z0-9]+(?:[-_][A-Z0-9]+)*$/.test(key))return {error:row+"کد گروه را با حروف انگلیسی یا عدد بنویسید."};
    const existing=grouped.get(key);
    if(existing&&(!group||simple.has(key)))
      return {error:row+"کد گروه با کد کالای ساده یکسان است."};
    if(existing&&existing.name!==name)return {error:row+"نام محصول برای این کد گروه متفاوت است."};
    if(existing?.variants.some(v=>v.title.toLowerCase()===model.toLowerCase()))return {error:row+"نام مدل در همین محصول تکراری است."};
    const product:SheetProduct=existing??{name,external_id:key,slug:"item-"+key.toLowerCase().replaceAll("_","-u-"),state:"draft",variants:[]};
    product.variants.push({sku,title:model||"پیش‌فرض",is_active:true,price_rial:price,on_hand:stock,sheet_row:i+2});
    if(!group)simple.add(key);
    grouped.set(key,product);
  }
  return {products:Array.from(grouped.values())};
}

type Job = {id:string;status:string;dry_run:boolean};
export function CatalogSheet({jobs,refresh}:{jobs:Job[];refresh:()=>Promise<void>}) {
  const [text,setText]=useState("");
  const [factor,setFactor]=useState(10);
  const [jobID,setJobID]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [multi,setMulti]=useState(false);
  const [mapping,mapColumns]=useState<number[]>([]);
  const headings=text.split("\n",1)[0].split("\t");
  function changeTable(value:string){
    reset();setText(value);
    const labels=value.split("\n",1)[0].split("\t").map(h=>h.trim().toLowerCase().replaceAll("ي","ی").replaceAll("ك","ک"));
    const detected=columns.map(aliases=>{
      const matches=labels.flatMap((h,i)=>aliases.includes(h)?[i]:[]);
      return matches.length===1?matches[0]:-1;
    });
    mapColumns(detected);
    if(detected[4]>=0||detected[5]>=0)setMulti(true);
  }
  async function openExcel(file:File){
    changeTable("");
    if(!/\.xlsx$/i.test(file.name)||file.size>3000000){setMessage("فایل باید با پسوند xlsx و حداکثر ۳ مگابایت باشد.");return}
    setBusy(true);
    try{
      const {readSheet}=await import("read-excel-file/browser");
      const rows=await readSheet(file,1,{parseNumber:value=>value});
      if(rows.length<2||rows.length>1001||rows.some(row=>row.length>80)){
        setMessage("برگه اول باید یک سطر عنوان، ۱ تا ۱۰۰۰ ردیف و حداکثر ۸۰ ستون داشته باشد.");return;
      }
      changeTable(rows.map(row=>row.map(value=>String(value??"").replace(/[\r\n\t]+/g," ")).join("\t")).join("\n"));
    }catch{setMessage("خواندن فایل ممکن نشد. فایل اکسل را بررسی کنید یا جدول را کپی کنید.")}
    finally{setBusy(false)}
  }
  const {products,error}=prepare(text,factor,multi?mapping:mapping.slice(0,4));
  const job=jobs.find(j=>j.id===jobID);
  const ready=job?.status==="completed" && job.dry_run;
  const waiting=busy || job?.status==="pending" || job?.status==="running";
  function reset(){setJobID("");setMessage("");}
  async function submit(){
    if(!products || waiting)return;
    const body=new FormData();
    body.set("file",new File([JSON.stringify({schema_version:2,create_only:true,products})],"products.json",{type:"application/json"}));
    body.set("source","catalog_sheet");
    body.set("dry_run",String(!ready));
    setBusy(true);
    try {
      const result=await api<Job>("/admin/imports",{method:"POST",body});
      setJobID(result.id);
      setMessage("درخواست ارسال شد. نتیجه در سابقه ورود اطلاعات نمایش داده می‌شود.");
      await refresh();
    } catch (e) {setMessage(e instanceof Error?e.message:"ارسال انجام نشد.");}
    finally {setBusy(false);}
  }
  return <section className="catalog-sheet">
    <h2>ثبت محصولات از اکسل</h2>
    <p>برای هر کالا یا مدل یک سطر بنویسید. برگه اول فایل خوانده می‌شود. کد کالا را برای حفظ صفر ابتدایی به صورت متن ذخیره کنید.</p>
    <div className="sheet-actions">
      <label className="admin-primary">انتخاب فایل اکسل <input type="file" accept=".xlsx" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value="";if(file)void openExcel(file)
    }}/></label>
      <a href="/products-template.xlsx" download>دانلود جدول خالی اکسل</a>
      <a href="/models-template.xlsx" download>جدول محصولات چندمدلی</a>
      <small>تا ۱۰۰۰ ردیف و ۳ مگابایت</small>
    </div>
    <small>یا جدول را همراه با عنوان ستون‌ها اینجا بچسبانید.</small>
    <textarea aria-label="جدول محصولات" disabled={busy} rows={5} value={text}
      placeholder={"نام محصول\tکد کالا\tقیمت\tموجودی\nکفش مشکی\tA-10\t۳۵۰۰۰۰\t۱۲"}
      onChange={e=>{changeTable(e.target.value)}}/>
    <label><input type="checkbox" checked={multi} disabled={busy} onChange={e=>{reset();setMulti(e.target.checked)}}/> چند مدل از یک محصول دارم</label>
    {multi&&<p>مثلاً برای دو رنگ کفش، نام محصول و کد گروه (مثل SHOE1) را در هر دو سطر یکسان بنویسید. نام مدل (مشکی یا سفید) و کد کالا باید متفاوت باشند. برای محصول ساده دو ستون آخر را خالی بگذارید.</p>}
    {text&&<><strong>ستون‌های جدول را بررسی کنید</strong>
      <div className="sheet-columns">{columns.slice(0,multi?6:4).map(([title],i)=><label key={title}>{title}
      <select disabled={busy} value={mapping[i]} onChange={e=>{reset();mapColumns(mapping.map((n,j)=>i===j?Number(e.target.value):n))}}>
        <option value={-1}>انتخاب ستون</option>
        {headings.map((h,j)=><option key={j} value={j}>{j+1} ـ {h}</option>)}
      </select></label>)}</div>
      {headings.length>(multi?6:4)&&<small>ستون‌های انتخاب‌نشده وارد نمی‌شوند.</small>}</>}
    <label>واحد قیمت <select disabled={busy} value={factor} onChange={e=>{reset();setFactor(Number(e.target.value))}}>
      <option value={10}>تومان</option><option value={1}>ریال</option>
    </select></label>
    {text && error && <p role="alert">{error}</p>}
    {products && <>
      <strong>پیش‌نمایش {products.length.toLocaleString("fa-IR")} محصول{multi&&" در "+products.reduce((n,p)=>n+p.variants.length,0).toLocaleString("fa-IR")+" ردیف"}</strong>
      <div className="sheet-preview"><table><thead><tr><th>نام محصول</th>{multi&&<th>مدل</th>}<th>کد کالا</th><th>قیمت ({factor===10?"تومان":"ریال"})</th><th>موجودی</th></tr></thead>
        <tbody>{products.flatMap(({name,variants,external_id})=>variants.map(v=><tr key={v.sku}><td>{name}{multi&&<small> ({external_id})</small>}</td>{multi&&<td>{v.title}</td>}<td dir="ltr">{v.sku}</td><td>{(v.price_rial/factor).toLocaleString("fa-IR")}</td><td>{v.on_hand.toLocaleString("fa-IR")}</td></tr>))}</tbody>
      </table></div>
      <p>فقط پیش‌نویس جدید ثبت می‌شود. در صورت تکراری بودن کد کالا یا نشانی محصول، هیچ سطری ذخیره نمی‌شود.</p>
      <button type="button" className="admin-primary" disabled={waiting || (job?.status==="completed" && !job.dry_run)} onClick={submit}>
        {waiting?"در حال پردازش…":ready?"تأیید و ثبت پیش‌نویس‌ها":"بررسی بدون ذخیره"}
      </button>
    </>}
    <span role="status">{job?.status==="failed"?"ثبت انجام نشد. جزئیات خطا را در سابقه ببینید.":job?.status==="completed"?(ready?"بررسی موفق بود. هنوز محصولی ذخیره نشده است.":"پیش‌نویس‌ها ثبت شدند."):message}</span>
  </section>;
}
