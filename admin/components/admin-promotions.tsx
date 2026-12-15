"use client";
import {useNavigationGuard} from "./admin-navigation-guard";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useAdminPermissions} from "./admin-shell";
import {FormEvent,useCallback,useEffect,useState} from "react";
import {BadgePercent,CalendarClock,Pencil,Target} from "lucide-react";
import {api} from "@/lib/api";
import {useAdminProductSearch, type ProductChoice} from "./admin-product-search";
import {parseToman} from "@/lib/catalog-money";
import {displayToman,toLatinDigits,formatPrice} from "@/lib/format";

type Promotion={id:string;is_bundle:boolean;code:string;name:string;kind:"percent"|"fixed"|"free_shipping";value:string;min_subtotal_rial:number;max_discount_rial:number|null;starts_at:string;ends_at:string;usage_limit:number|null;per_user_limit:number|null;is_active:boolean;stackable:boolean;product_ids:string[];category_ids:string[];redemptions:number};
type Category={id:string;name:string};
type FormState={bundle:boolean;code:string;name:string;kind:Promotion["kind"];value:string;min:string;max:string;starts:string;ends:string;usage:string;perUser:string;active:boolean;productIDs:string[];categoryIDs:string[]};
function localInput(date:Date){const local=new Date(date.getTime()-date.getTimezoneOffset()*60000);return local.toISOString().slice(0,16)}
function emptyForm():FormState{const now=new Date();const end=new Date(now);end.setDate(end.getDate()+30);return{bundle:false,code:"",name:"",kind:"percent",value:"10",min:"0",max:"",starts:localInput(now),ends:localInput(end),usage:"",perUser:"1",active:true,productIDs:[],categoryIDs:[]}}
function selectedValues(event:React.ChangeEvent<HTMLSelectElement>){return Array.from(event.currentTarget.selectedOptions,item=>item.value)}

export function AdminPromotions(){
  const permissions=useAdminPermissions();
  const canWrite=permissions.includes("promotions.write");
  const catalog=permissions.includes("catalog.read");
  const[items,setItems]=useState<Promotion[]>([]);const[categories,setCategories]=useState<Category[]>([]);const[open,setOpen]=useState(false);const[query,setQuery]=useState("");const[choices,setChoices]=useState<Record<string,string>>({});const{products,status}=useAdminProductSearch(query,open&&catalog);const[form,setForm]=useState<FormState>(()=>emptyForm());const[editing,setEditing]=useState<string>();const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
  const [cleanForm,setCleanForm]=useState(form);
  const promotionDirty=open&&JSON.stringify(form)!==JSON.stringify(cleanForm);
  useNavigationGuard(promotionDirty,busy);
  const load=useCallback(async()=>{
    try{setItems(await api<Promotion[]>("/admin/promotions"))}
    catch(error){setMessage(error instanceof Error?error.message:"دریافت تخفیف‌ها انجام نشد.")}
  },[]);
  useEffect(()=>{
    if(!open||!catalog)return;
    const controller=new AbortController();
    api<Category[]>("/admin/categories",{signal:controller.signal}).then(setCategories).catch(()=>{
      if(!controller.signal.aborted)setMessage("دسته‌های محصول دریافت نشدند.");
    });
    return ()=>controller.abort();
  },[open,catalog]);
  useEffect(()=>{void load()},[load]);
  useEffect(()=>{
    if(open)document.getElementById("promotion-editor")?.scrollIntoView({block:"start"});
  },[open,editing]);
  useEffect(()=>{
    if (!editing || !open || !catalog) return;
    const ids=items.find(item=>item.id===editing)?.product_ids ?? [];
    let current=true;
    void Promise.all(Array.from({length:Math.ceil(ids.length/100)},(_,page)=>{
      const params=new URLSearchParams({group:"product",limit:"100",ids:ids.slice(page*100,page*100+100).join(",")});
      return api<ProductChoice[]>(`/admin/products?${params}`);
    })).then(results=>{
      if(current)setChoices(old=>({...Object.fromEntries(results.flat().map(item=>[item.product_id,item.name])),...old}));
    }).catch(()=>{if(current)setMessage("نام برخی محصولات انتخاب‌شده دریافت نشد.")});
    return ()=>{current=false};
  },[editing,items,open,catalog]);
  function edit(item:Promotion){if(busy||(promotionDirty&&!confirm("تغییرات تخفیف فعلی کنار گذاشته شود؟")))return;setQuery("");setOpen(true);setEditing(item.id);const next:FormState={bundle:!!item.is_bundle,code:item.code,name:item.name,kind:item.kind,value:item.kind==="fixed"?displayToman(Number(item.value)):String(Number(item.value)),min:displayToman(item.min_subtotal_rial),max:item.max_discount_rial==null?"":displayToman(item.max_discount_rial),starts:localInput(new Date(item.starts_at)),ends:localInput(new Date(item.ends_at)),usage:item.usage_limit==null?"":String(item.usage_limit),perUser:item.per_user_limit==null?"":String(item.per_user_limit),active:item.is_active,productIDs:item.product_ids,categoryIDs:item.category_ids};setForm(next);setCleanForm(next)}
  function reset(){setOpen(false);setQuery("");setEditing(undefined);const next=emptyForm();setForm(next);setCleanForm(next)}
  const startsAt=new Date(form.starts);
  const endsAt=new Date(form.ends);
  const validDates=Number.isFinite(+startsAt)&&Number.isFinite(+endsAt)&&endsAt>startsAt;
  const campaignDate=(date:Date)=>date.toLocaleString("fa-IR",{timeZone:"Asia/Tehran"});
  const fixed=parseToman(form.value);
  const percent=toLatinDigits(form.value.trim()).replace("٫",".");
  const min=form.min.trim()?parseToman(form.min):0;
  const max=form.max.trim()?parseToman(form.max):null;
  const amountError=form.kind==="percent"&&(!/^\d+(?:\.\d{1,2})?$/.test(percent)||Number(percent)<=0||Number(percent)>100)
    ?"درصد باید بیشتر از صفر و حداکثر ۱۰۰ باشد و تا دو رقم اعشار داشته باشد."
    :form.kind==="fixed"&&!fixed?"مبلغ تخفیف را بیشتر از صفر و با حداکثر یک رقم اعشار وارد کنید."
    :min===null?"حداقل خرید را به تومان با حداکثر یک رقم اعشار وارد کنید."
    :form.max.trim()&&max===null?"سقف تخفیف را به تومان با حداکثر یک رقم اعشار وارد کنید.":"";
  async function submit(event:FormEvent){event.preventDefault();if(!canWrite||busy||amountError)return;if(form.bundle&&(form.productIDs.length<2||form.productIDs.length>20)){setMessage("برای بسته بین ۲ تا ۲۰ محصول متفاوت انتخاب کنید.");return}if(!validDates){setMessage("زمان پایان باید بعد از زمان شروع باشد.");return}setBusy(true);setMessage("");const payload={is_bundle:form.bundle,code:form.code.trim().toUpperCase(),name:form.name.trim(),kind:form.kind,value:form.kind==="free_shipping"?"0":form.kind==="fixed"?String(fixed):percent,min_subtotal_rial:min,max_discount_rial:max,starts_at:startsAt.toISOString(),ends_at:endsAt.toISOString(),usage_limit:form.usage===""?null:Number(form.usage),per_user_limit:form.perUser===""?null:Number(form.perUser),is_active:form.active,stackable:form.bundle?false:items.find(item=>item.id===editing)?.stackable??false,product_ids:form.productIDs,category_ids:form.bundle?[]:form.categoryIDs};try{await api(editing?`/admin/promotions/${editing}`:"/admin/promotions",{method:editing?"PUT":"POST",body:JSON.stringify(payload)});setMessage(editing?"تخفیف به‌روزرسانی شد.":"تخفیف جدید ایجاد شد.");reset();await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره تخفیف انجام نشد.")}finally{setBusy(false)}}
  return <section id="promotions" className="admin-promotions"><AdminDraftRecovery id="promotion:editor" label="تخفیف" value={{form,editing,choices}} baseline={items} dirty={promotionDirty} enabled={canWrite} busy={busy} restore={v=>{setForm(v.form);setEditing(v.editing);setChoices(v.choices);setOpen(true)}}/><div className="admin-section-title"><div><span>فروش و بازاریابی</span><h2>تخفیف‌ها و بسته‌های پیشنهادی</h2><p>کد تخفیف یا بستهٔ خرید چند محصول با تخفیف خودکار تعریف کنید.</p></div><BadgePercent aria-hidden="true"/></div><p className="admin-message" role="status">{message}</p>
    {canWrite&&<button type="button" className="admin-primary" onClick={()=>{if(busy||(promotionDirty&&!confirm("تغییرات تخفیف فعلی کنار گذاشته شود؟")))return;reset();setOpen(true)}}>تخفیف جدید</button>}{canWrite&&catalog&&<button type="button" className="admin-primary" disabled={busy} onClick={()=>{if(promotionDirty&&!confirm("تغییرات فعلی کنار گذاشته شود؟"))return;reset();const next={...emptyForm(),bundle:true,perUser:""};setForm(next);setCleanForm(next);setOpen(true)}}>بستهٔ پیشنهادی جدید</button>}
    <div className="promotion-list">{items.map(item=><article key={item.id} data-active={item.is_active}><header><span><bdi dir={item.is_bundle?"rtl":"ltr"}>{item.is_bundle?"بستهٔ ترکیبی":item.code}</bdi><small>{item.name}</small></span><em>{!item.is_active?"غیرفعال":Date.parse(item.ends_at)<=Date.now()?"پایان‌یافته":Date.parse(item.starts_at)>Date.now()?"زمان‌بندی‌شده":"فعال"}</em></header><div><span>نوع<b>{item.kind==="percent"?`${Number(item.value).toLocaleString("fa-IR")}%`:item.kind==="fixed"?formatPrice(Number(item.value)):"ارسال رایگان"}</b></span><span>مصرف<b>{item.redemptions.toLocaleString("fa-IR")}{item.usage_limit?` از ${item.usage_limit.toLocaleString("fa-IR")}`:""}</b></span><span>پایان<b>{new Date(item.ends_at).toLocaleDateString("fa-IR")}</b></span></div>{canWrite&&<button type="button" onClick={()=>edit(item)}><Pencil/> ویرایش</button>}</article>)}{!items.length&&<p className="analytics-empty">هنوز تخفیف یا بسته‌ای تعریف نشده است.</p>}</div>
    {canWrite&&open&&<form id="promotion-editor" className="promotion-editor" onSubmit={submit}><div className="promotion-form-head"><h3>{form.bundle?(editing?"ویرایش بستهٔ پیشنهادی":"ایجاد بستهٔ پیشنهادی"):(editing?"ویرایش کد تخفیف":"ایجاد کد تخفیف")}</h3><button type="button" className="secondary" onClick={()=>{if(!busy&&(!promotionDirty||confirm("تغییرات تخفیف کنار گذاشته شود؟")))reset()}}>انصراف</button></div><label hidden={form.bundle}>کد<input dir="ltr" pattern="[A-Za-z0-9_-]{3,32}" value={form.code} onChange={event=>setForm({...form,code:event.target.value.toUpperCase()})} placeholder="SAVE20" required={!form.bundle}/></label><label>{form.bundle?"نام بستهٔ پیشنهادی":"عنوان"}<input value={form.name} onChange={event=>setForm({...form,name:event.target.value})} placeholder={form.bundle?"مثلاً بستهٔ پیشنهادی نظافت خانه":"تخفیف خرید اول"} required/></label><label>نوع<select value={form.kind} onChange={event=>setForm({...form,value:"",kind:event.target.value as Promotion["kind"]})}><option value="percent">درصدی</option><option value="fixed">مبلغ ثابت</option>{!form.bundle&&<option value="free_shipping">ارسال رایگان</option>}</select></label>
      {form.kind!=="free_shipping"&&<label>{form.kind==="percent"?"درصد تخفیف":"مبلغ تخفیف (تومان)"}<input inputMode="decimal" dir="ltr" value={form.value} onChange={event=>setForm({...form,value:event.target.value})} required/></label>}
      <label>حداقل خرید (تومان)<input inputMode="decimal" dir="ltr" value={form.min} onChange={event=>setForm({...form,min:event.target.value})}/></label>
      <label>سقف تخفیف (تومان)<input inputMode="decimal" dir="ltr" value={form.max} onChange={event=>setForm({...form,max:event.target.value})} placeholder="بدون سقف"/></label>
      {amountError&&<p role="alert">{amountError}</p>}
      <label><CalendarClock/> شروع<input type="datetime-local" value={form.starts} onChange={event=>setForm({...form,starts:event.target.value})} required/></label><label><CalendarClock/> پایان<input type="datetime-local" value={form.ends} onChange={event=>setForm({...form,ends:event.target.value})} required/></label><label>سقف مصرف کل<input type="number" min="1" value={form.usage} onChange={event=>setForm({...form,usage:event.target.value})} placeholder="نامحدود"/></label><label>سقف هر کاربر<input type="number" min="1" value={form.perUser} onChange={event=>setForm({...form,perUser:event.target.value})} placeholder="نامحدود"/></label>{catalog?<><fieldset className="promotion-target promotion-product-picker"><legend>محصولات مشمول</legend><input aria-label="جست‌وجوی محصولات مشمول" placeholder="نام، مدل، SKU یا بارکد" value={query} onChange={event=>setQuery(event.target.value)}/><p role="status">{status}</p>
      <div className="promotion-product-results">{form.productIDs.map(id=><button type="button" key={id} onClick={()=>setForm(current=>({...current,productIDs:current.productIDs.filter(value=>value!==id)}))}>{choices[id]??id} ×</button>)}</div>
      <div className="promotion-product-results">{products.filter((item,index,all)=>!form.productIDs.includes(item.product_id)&&all.findIndex(other=>other.product_id===item.product_id)===index).map(item=><button type="button" key={item.product_id} disabled={form.bundle&&form.productIDs.length>=20} onClick={()=>{setChoices(current=>({...current,[item.product_id]:item.name}));setForm(current=>({...current,productIDs:[...new Set([...current.productIDs,item.product_id])]}))}}>{item.name} {item.sku&&<bdi>{item.sku}</bdi>} +</button>)}</div>
      <small>{form.bundle?"بین ۲ تا ۲۰ محصول متفاوت انتخاب کنید. از هر محصول یک عدد، یک بستهٔ کامل می‌سازد. مشتری می‌تواند تنوع دلخواه هر محصول را انتخاب کند. کالای وزنی در این نوع بسته پشتیبانی نمی‌شود.":"انتخاب خالی یعنی محدودیتی بر اساس محصول وجود ندارد."}</small></fieldset><label hidden={form.bundle} className="promotion-target"><Target/> دسته‌های مشمول<select multiple value={form.categoryIDs} onChange={event=>setForm({...form,categoryIDs:selectedValues(event)})}>{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><small>محصول در دسته اصلی یا دسته‌های وابسته بررسی می‌شود.</small></label></>:<p>{editing?"محدودیت‌های قبلی کالا و دسته حفظ می‌شوند.":"این تخفیف برای همه کالاهاست."} انتخاب کالا و دسته به دسترسی مشاهده کاتالوگ نیاز دارد.</p>}<label className="promotion-active"><input type="checkbox" checked={form.active} onChange={event=>setForm({...form,active:event.target.checked})}/> فعال و قابل استفاده</label><div className="promotion-summary"><strong>{form.bundle?"خلاصه بسته":"خلاصه تخفیف"}</strong>{form.bundle&&<p>با خرید هم‌زمان تمام محصولات بسته، تخفیف خودکار محاسبه می‌شود. در رقابت با کد تخفیف، مبلغ بهتر اعمال می‌شود و دو تخفیف جمع نمی‌شوند. تخفیف مبلغی برای هر بستهٔ کامل است؛ سقف تخفیف برای کل سفارش محاسبه می‌شود.</p>}<p>{form.kind==="percent"?`${form.value}٪`:form.kind==="fixed"?formatPrice(fixed):"ارسال رایگان"} · {form.productIDs.length} محصول، {form.categoryIDs.length} دسته · سقف مصرف {form.usage||"نامحدود"} · سقف هر کاربر {form.perUser||"نامحدود"}</p>{validDates&&<p>به وقت تهران: {campaignDate(startsAt)} تا {campaignDate(endsAt)}</p>}</div><button className="admin-primary" disabled={busy||!!amountError}>{busy?"در حال ذخیره…":editing?"ذخیره تغییرات":form.bundle?"ایجاد بستهٔ پیشنهادی":"ایجاد تخفیف"}</button></form>}
  </section>;
}
