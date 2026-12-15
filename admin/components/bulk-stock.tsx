"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {useEffect,useState,type FormEvent} from "react";
import {useNavigationGuard} from "./admin-navigation-guard";
import {api,APIError} from "@/lib/api";
import {AdminMoneyInput} from "./admin-money-input";
import {formatToman} from "@/lib/format";
type Stock={grams:number;reserved:number;step:number;price:number};
function kiloPrice(stock:Stock){
 if(!stock.step||!Number.isSafeInteger(stock.price))return null;
 const scaled=BigInt(stock.price)*1000n;
 if(scaled%BigInt(stock.step))return null;
 const price=Number(scaled/BigInt(stock.step));
 return Number.isSafeInteger(price)?price:null;
}
export function BulkStock({id,changed,canAdjust}:{canAdjust:boolean;id:string;changed:()=>void}){
 const [stock,setStock]=useState<Stock>();
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const [conflict,setConflict]=useState(false);
 const [revision,setRevision]=useState(0);
 const [dirty,setDirty]=useState(false);
 useNavigationGuard(dirty,busy);
 const [weight,setWeight]=useState(100);
 const [price,setPrice]=useState<number|null>();
 const step=stock?.step||weight;
 const initial=stock?kiloPrice(stock):null;
 const kilo=price===undefined?initial:price;
 const scaled=kilo&&Number.isSafeInteger(step)&&step>0&&step<=1000000?BigInt(kilo)*BigInt(step):null;
 const exact=scaled!==null&&scaled%1000n===0n;
 const path=`/admin/inventory/${id}/bulk`;
 useEffect(()=>{const controller=new AbortController();api<Stock>(path,{signal:controller.signal}).then(result=>{if(!controller.signal.aborted)setStock(result)}).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت موجودی وزنی انجام نشد.")});return ()=>controller.abort()},[path,revision]);
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(conflict||!canAdjust||!stock||!exact||busy||!kilo||kilo>1e12)return;
  const values=new FormData(event.currentTarget);
  setBusy(true);
  try{setStock(await api<Stock>(path,{method:"PUT",body:JSON.stringify({step,price_per_kg:kilo,grams:Number(values.get("grams")),previous:stock.grams,previous_price:stock.price})}));setPrice(undefined);changed();setMessage("موجودی و قیمت وزنی ثبت شد.")}
  catch(e){if(e instanceof APIError&&e.status===409)setConflict(true);setMessage(e instanceof Error?e.message:"ذخیره انجام نشد.")}finally{setBusy(false)}
 }
 if(!canAdjust)return <section>
   <h3>موجودی مشترک وزنی</h3>
   {stock?<p>کل مخزن {stock.grams.toLocaleString("fa-IR")} گرم · رزرو {stock.reserved.toLocaleString("fa-IR")} گرم · هر بستهٔ {stock.step.toLocaleString("fa-IR")} گرمی {formatToman(stock.price)}</p>:<p role="status">{message||"در حال دریافت موجودی…"}</p>}
 </section>;
 return <section className="inventory-history"><AdminDraftRecovery id={`product-bulk:${id}`} label="فروش وزنی" value={{weight,price}} baseline={stock} dirty={dirty} enabled={canAdjust} busy={busy} restore={v=>{setWeight(v.weight);setPrice(v.price);setDirty(true)}}/><h3>فروش وزنی و موجودی مشترک</h3><p>همهٔ تنوع‌های وزنی این محصول از یک مخزن برداشت می‌کنند. برای بستهٔ ۵۰۰ گرمی، گام را ۵۰۰ وارد کنید.</p>
 {stock&&<form key={[id,stock.step,stock.grams,stock.price].join("-")} className="inventory-adjust" onChange={()=>setDirty(true)} onSubmit={save}>
 <label>موجودی کل مخزن (گرم)<input name="grams" type="number" required max={2147483647} min={stock.reserved} defaultValue={stock.grams}/></label>
 <small>رزرو شده {stock.reserved.toLocaleString("fa-IR")} گرم</small>
 <label>وزن هر گام یا بسته (گرم)<input name="step" type="number" min="1" max="1000000" required readOnly={!!stock.step} defaultValue={step} onChange={event=>setWeight(event.target.valueAsNumber)}/></label>
 <label>قیمت فروش هر کیلو<AdminMoneyInput name="price" label="قیمت فروش هر کیلو" required min={1} max={1e12} defaultValue={initial} onValueChange={value=>setPrice(value?Number(value):null)}/></label>
 {exact?<small>قیمت هر بستهٔ {step.toLocaleString("fa-IR")} گرمی {formatToman(Number(scaled/1000n))}</small>
 :scaled!==null?<small role="alert">قیمت هر بسته کسری از ریال می‌شود. قیمت هر کیلو یا وزن بسته را تغییر دهید.</small>
 :stock.step>0&&initial===null?<small role="alert">قیمت فعلی به قیمت دقیق هر کیلو تبدیل نمی‌شود. قیمت جدید وارد کنید.</small>:null}
 <button className="inventory-primary" disabled={busy||conflict||!exact}>ثبت تنظیمات وزنی</button></form>}<p role="status">{message}</p>
 {conflict&&<button type="button" className="secondary" onClick={()=>{
   if(dirty&&!window.confirm("تغییرات ثبت‌نشده کنار گذاشته شود و اطلاعات جدید دریافت شود؟"))return;
   setDirty(false);setStock(undefined);setPrice(undefined);setWeight(100);
   setConflict(false);setMessage("");setRevision(value=>value+1);
 }}>دریافت قیمت و موجودی جدید</button>}</section>
}
