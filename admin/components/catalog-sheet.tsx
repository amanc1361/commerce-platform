"use client";

import {useEffect,useRef,useState} from "react";
import {api} from "@/lib/api";
import {prepareCatalogSheet as prepare,sheetColumns as columns} from "@/lib/catalog-sheet";
import {withSheetFields,type SheetField} from "@/lib/catalog-sheet-fields";
import {useNavigationGuard} from "./admin-navigation-guard";

type Job = {id:string;status:string;dry_run:boolean};
export function CatalogSheet({jobs,refresh}:{jobs:Job[];refresh:()=>Promise<void>}) {
  const [text,setText]=useState("");
  const [factor,setFactor]=useState(10);
  const [jobID,setJobID]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [multi,setMulti]=useState(false),[update,setUpdate]=useState(false);
  const [category,setCategory]=useState(""),[categories,setCategories]=useState<{id:string;name:string}[]>([]);
  const [fields,setFields]=useState<SheetField[]>([]),[fieldMapping,setFieldMapping]=useState<Record<string,number>>({});
  const [fieldsReady,setFieldsReady]=useState(false),[fieldAttempt,setFieldAttempt]=useState(0);
  const versions=useRef(new Map<string,string>());
  useEffect(()=>{
    const controller=new AbortController();setFieldsReady(false);
    api<{categories:{id:string;name:string}[];fields:SheetField[]}>("/admin/imports/sheet-fields?"+new URLSearchParams({category}),{signal:controller.signal}).then(result=>{if(!controller.signal.aborted){setCategories(result.categories);setFields(result.fields);setFieldsReady(true)}}).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت دسته و مشخصات انجام نشد. دوباره تلاش کنید.")});
    return()=>controller.abort();
  },[category,fieldAttempt]);
  const [photos,setPhotos]=useState<File[]>([]);
  const [previews,setPreviews]=useState<{url:string;name:string}[]>([]);
  const uploaded=useRef(new Map<File,{key:string;mime_type:string}>());
  useEffect(()=>{
    const items=photos.map(file=>({name:file.name,url:URL.createObjectURL(file)}));setPreviews(items);
    return()=>items.forEach(item=>URL.revokeObjectURL(item.url));
  },[photos]);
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
    if(!update&&(detected[4]>=0||detected[5]>=0))setMulti(true);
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
  const prepared=prepare(text,factor,mapping.map((index,i)=>(update&&i>=4)||(!multi&&(i===4||i===5))?-1:index),!update&&multi,update);
  const enriched=update?{products:prepared.products,error:undefined}:withSheetFields(prepared.products,text,mapping[1],category,fields,fieldMapping);
  const products=enriched.products,error=prepared.error||enriched.error;
  const job=jobs.find(j=>j.id===jobID);
  const ready=job?.status==="completed" && job.dry_run;
  const waiting=busy || job?.status==="pending" || job?.status==="running" || (!update&&!fieldsReady);
  useNavigationGuard((!!text||photos.length>0)&&!(job?.status==="completed"&&!job.dry_run),busy||job?.status==="pending"||job?.status==="running");
  function reset(){setJobID("");setMessage("");versions.current.clear();}
  async function submit(){
    if(!products || waiting)return;
    const variants=products.flatMap(product=>product.variants);
    const matches=new Map<string,{file:File;position:number}[]>();
    for(const file of update?[]:photos){
      const stem=file.name.replace(/\.[^.]+$/,"").toUpperCase(),match=stem.match(/^(.*)__([1-9][0-9]*)$/);
      const sku=match?match[1]:stem,position=match?Number(match[2])-1:0;
      if(!variants.some(row=>row.sku===sku)||(matches.get(sku)??[]).some(photo=>photo.position===position)||position>99){setMessage("نام عکس باید کد کالا و شمارهٔ اختیاری باشد؛ هر شماره فقط یک بار: "+file.name);return}
      matches.set(sku,[...(matches.get(sku)??[]),{file,position}]);
    }
    const body=new FormData();

    body.set("source","catalog_sheet");
    body.set("dry_run",String(!ready));
    setBusy(true);
    try {
      for(const file of update?[]:photos){
        if(uploaded.current.has(file))continue;
        const form=new FormData();form.set("file",file);
        const object=await api<{key:string;mime_type:string}>("/admin/imports/media",{method:"POST",body:form});
        if(!object.key||!object.mime_type.startsWith("image/"))throw Error("ثبت تصویر معتبر انجام نشد.");
        uploaded.current.set(file,object);
      }
      if(update){
        if(!ready){
          const snapshots=await api<{sku:string;version:string}[]>("/admin/imports/sheet-snapshot",{method:"POST",body:JSON.stringify({skus:variants.map(row=>row.sku)})});
          versions.current=new Map(snapshots.map(row=>[row.sku,row.version]));
        }
        const updates=variants.map(row=>{const version=versions.current.get(row.sku);if(!version)throw Error("نسخهٔ کد کالا پیدا نشد؛ بررسی را دوباره انجام دهید.");return {sku:row.sku,version,price_rial:row.price_rial,on_hand:row.on_hand}});
        body.set("file",new File([JSON.stringify({schema_version:3,updates})],"updates.json",{type:"application/json"}));
      }else{
        const payload=products.map(product=>{
          const media=product.variants.flatMap(row=>(matches.get(row.sku)??[]).sort((a,b)=>a.position-b.position).map(photo=>{
            const object=uploaded.current.get(photo.file);if(!object)throw Error("فایل تصویر آماده نیست.");
            return {sku:row.sku,kind:"image",media_key:object.key,mime_type:object.mime_type,alt:product.name,position:photo.position,is_primary:false};
          }));
          if(media.length)media.unshift({...media[0],sku:"",position:0,is_primary:true});
          return {...product,media};
        });
        body.set("file",new File([JSON.stringify({schema_version:2,create_only:true,products:payload})],"products.json",{type:"application/json"}));
      }
      const result=await api<Job>("/admin/imports",{method:"POST",body});
      setJobID(result.id);
      setMessage("درخواست ارسال شد. نتیجه در سابقه ورود اطلاعات نمایش داده می‌شود.");
      await refresh();
    } catch (e) {setMessage(e instanceof Error?e.message:"ارسال انجام نشد.");}
    finally {setBusy(false);}
  }
  return <section className="catalog-sheet">
    <h2>ورود و به‌روزرسانی محصولات از اکسل</h2>
    <label>نوع عملیات<select disabled={busy || job?.status==="pending" || job?.status==="running"} value={update?"update":"create"} onChange={event=>{reset();setUpdate(event.target.value==="update");setMulti(false)}}><option value="create">ساخت پیش‌نویس جدید</option><option value="update">به‌روزرسانی قیمت و موجودی کدهای موجود</option></select></label>
    {update&&<p>فقط قیمت و موجودی تغییر می‌کنند. نام، مدل، دسته، تصاویر و وضعیت انتشار حفظ می‌شوند. تغییر کالا یا موجودی پس از بررسی، ثبت را متوقف می‌کند.</p>}
    {!update&&<><label>دستهٔ مشترک محصولات<select value={category} disabled={busy || job?.status==="pending" || job?.status==="running"} onChange={event=>{reset();setCategory(event.target.value);setFields([]);setFieldMapping({});setFieldsReady(false)}}><option value="">بدون دسته</option>{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>{!fieldsReady&&<button type="button" disabled={busy || job?.status==="pending" || job?.status==="running"} onClick={()=>setFieldAttempt(value=>value+1)}>دریافت دوبارهٔ دسته و مشخصات</button>}</>}
    <p>برای هر کالا یا مدل یک سطر بنویسید. برگه اول فایل خوانده می‌شود. کد کالا را برای حفظ صفر ابتدایی به صورت متن ذخیره کنید.</p>
    <div className="sheet-actions">
      <label className="admin-primary">انتخاب فایل اکسل <input type="file" accept=".xlsx" disabled={busy || job?.status==="pending" || job?.status==="running"} onChange={e=>{
      const file=e.target.files?.[0];e.target.value="";if(file)void openExcel(file)
    }}/></label>
      <a href="/products-template.xlsx" download>دانلود جدول خالی اکسل</a>
      <a href="/models-template.xlsx" download>جدول محصولات چندمدلی</a>
      <small>تا ۱۰۰۰ ردیف و ۳ مگابایت</small>
    </div>
    <small>یا جدول را همراه با عنوان ستون‌ها اینجا بچسبانید.</small>
    <textarea aria-label="جدول محصولات" disabled={busy || job?.status==="pending" || job?.status==="running"} rows={5} value={text}
      placeholder={"نام محصول\tکد کالا\tقیمت\tموجودی\nکفش مشکی\tA-10\t۳۵۰۰۰۰\t۱۲"}
      onChange={e=>{changeTable(e.target.value)}}/>
    {!update&&<label><input type="checkbox" checked={multi} disabled={busy || job?.status==="pending" || job?.status==="running"} onChange={e=>{reset();setMulti(e.target.checked)}}/> چند مدل از یک محصول دارم</label>}
    {multi&&<p>مثلاً برای دو رنگ کفش، نام محصول و کد گروه (مثل SHOE1) را در هر دو سطر یکسان بنویسید. نام مدل (مشکی یا سفید) و کد کالا باید متفاوت باشند. برای محصول ساده دو ستون آخر را خالی بگذارید.</p>}
    {text&&<><strong>ستون‌های جدول را بررسی کنید</strong>
      <div className="sheet-columns">{columns.map(([title],i)=>(update&&i>=4)||([4,5].includes(i)&&!multi)?null:<label key={title}>{title}
      <select disabled={busy || job?.status==="pending" || job?.status==="running"} value={mapping[i]??-1} onChange={e=>{reset();mapColumns(mapping.map((n,j)=>i===j?Number(e.target.value):n))}}>
        <option value={-1}>{i>=6||(update&&i===0)?"وارد نشود (اختیاری)":"انتخاب ستون"}</option>
        {headings.map((h,j)=><option key={j} value={j}>{j+1} ـ {h}</option>)}
      </select></label>)}</div>
      {headings.length>(multi?8:6)&&<small>ستون‌های انتخاب‌نشده وارد نمی‌شوند.</small>}</>}
    {!update&&fields.length>0&&text&&<div className="sheet-columns"><strong>ستون‌های مشخصات دسته</strong>{fields.map(field=><label key={field.code}>{field.name}<select disabled={busy || job?.status==="pending" || job?.status==="running"} value={fieldMapping[field.code]??-1} onChange={event=>{reset();setFieldMapping(old=>({...old,[field.code]:Number(event.target.value)}))}}><option value={-1}>وارد نشود</option>{headings.map((heading,index)=><option key={index} value={index}>{index+1} ـ {heading}</option>)}</select></label>)}</div>}
    {!update&&<label>تصاویر ردیف‌ها (اختیاری)<input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" disabled={waiting} onChange={event=>{
      const files=Array.from(event.target.files??[]);event.target.value="";reset();
      if(files.length>100||files.some(file=>!file.size||file.size>8*1024*1024||!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type))||files.reduce((sum,file)=>sum+file.size,0)>128*1024*1024){setMessage("تا ۱۰۰ عکس JPG، PNG، WebP یا GIF، هرکدام حداکثر ۸ مگابایت و جمعاً ۱۲۸ مگابایت انتخاب کنید.");return}
      uploaded.current.clear();setPhotos(files);
    }}/><small>نام هر عکس کد کالا باشد، مانند A-10.jpg. برای چند عکس از A-10__1.jpg و A-10__2.jpg استفاده کنید. نخستین عکس محصول، تصویر اصلی هم می‌شود. عکس‌ها پیش از بررسی آزمایشی به کتابخانه می‌روند؛ در این مرحله محصولی ساخته نمی‌شود.</small></label>}
    {!update&&!!previews.length&&<div className="sheet-photos">{previews.slice(0,12).map(photo=><figure key={photo.name}><img src={photo.url} alt={photo.name} width={72} height={72}/><figcaption>{photo.name}</figcaption></figure>)}<button type="button" disabled={waiting} onClick={()=>{reset();uploaded.current.clear();setPhotos([])}}>کنارگذاشتن عکس‌های انتخابی</button></div>}
    <label>واحد قیمت <select disabled={busy || job?.status==="pending" || job?.status==="running"} value={factor} onChange={e=>{reset();setFactor(Number(e.target.value))}}>
      <option value={10}>تومان</option><option value={1}>ریال</option>
    </select></label>
    {text && error && <p role="alert">{error}</p>}
    {products && <>
      <strong>پیش‌نمایش {products.length.toLocaleString("fa-IR")} محصول{multi&&" در "+products.reduce((n,p)=>n+p.variants.length,0).toLocaleString("fa-IR")+" ردیف"}</strong>
      <div className="sheet-preview"><table><thead><tr><th>نام محصول</th>{multi&&<th>مدل</th>}<th>کد کالا</th><th>قیمت ({factor===10?"تومان":"ریال"})</th><th>موجودی</th></tr></thead>
        <tbody>{products.flatMap(({name,variants,external_id})=>variants.map(v=><tr key={v.sku}><td>{name}{multi&&<small> ({external_id})</small>}</td>{multi&&<td>{v.title}</td>}<td dir="ltr">{v.sku}</td><td>{(v.price_rial/factor).toLocaleString("fa-IR")}</td><td>{v.on_hand.toLocaleString("fa-IR")}</td></tr>))}</tbody>
      </table></div>
      <p>{update?"همهٔ ردیف‌ها یک‌جا ثبت می‌شوند؛ وجود کد ناشناخته یا تعارض نسخه مانع ثبت است.":"فقط پیش‌نویس جدید ثبت می‌شود. در صورت تکراری بودن کد کالا یا نشانی محصول، هیچ سطری ذخیره نمی‌شود."}</p>
      <button type="button" className="admin-primary" disabled={waiting || (job?.status==="completed" && !job.dry_run)} onClick={submit}>
        {waiting?"در حال پردازش…":ready?(update?"تأیید و به‌روزرسانی":"تأیید و ثبت پیش‌نویس‌ها"):"بررسی بدون ذخیره"}
      </button>
    </>}
    <span role="status">{job?.status==="failed"?"ثبت انجام نشد. جزئیات خطا را در سابقه ببینید.":job?.status==="completed"?(ready?"بررسی موفق بود. هنوز محصولی ذخیره نشده است.":(update?"قیمت و موجودی به‌روزرسانی شدند.":"پیش‌نویس‌ها ثبت شدند.")):message}</span>
  </section>;
}
