"use client";
import {useEffect,useState,type FormEvent} from "react";
import {api} from "@/lib/api";
type Stock={grams:number;reserved:number;step:number;price:number};
export function BulkStock({id,changed}:{id:string;changed:()=>void}){
 const [stock,setStock]=useState<Stock>();
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const path=`/admin/inventory/${id}/bulk`;
 useEffect(()=>{const controller=new AbortController();api<Stock>(path,{signal:controller.signal}).then(setStock).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت موجودی وزنی انجام نشد.")});return ()=>controller.abort()},[path]);
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!stock)return;
  const values=new FormData(event.currentTarget);
  setBusy(true);
  try{setStock(await api<Stock>(path,{method:"PUT",body:JSON.stringify({step:stock.step||Number(values.get("step")),price_per_kg:Number(values.get("price")),grams:Number(values.get("grams")),previous:stock.grams})}));changed();setMessage("موجودی و قیمت وزنی ثبت شد.")}
  catch(e){setMessage(e instanceof Error?e.message:"ذخیره انجام نشد.")}finally{setBusy(false)}
 }
 return <details open={stock?.step?true:undefined}><summary>فروش وزنی و موجودی مشترک</summary><p>همهٔ تنوع‌های وزنی این محصول از یک مخزن برداشت می‌کنند. برای بستهٔ ۵۰۰ گرمی، گام را ۵۰۰ وارد کنید.</p>
 {stock&&<form key={[id,stock.step,stock.grams,stock.price].join("-")} className="inventory-adjust" onSubmit={save}>
 <label>موجودی کل مخزن (گرم)<input name="grams" type="number" required min={stock.reserved} defaultValue={stock.grams}/></label>
 <small>رزرو شده {stock.reserved.toLocaleString("fa-IR")} گرم</small>
 <label>وزن هر گام یا بسته (گرم)<input name="step" type="number" min="1" max="1000000" required readOnly={!!stock.step} defaultValue={stock.step||100}/></label>
 <label>قیمت فروش هر کیلو (ریال)<input name="price" type="number" required min="1" defaultValue={stock.step?stock.price*1000/stock.step:undefined}/></label>
 <button disabled={busy}>ثبت تنظیمات وزنی</button></form>}<p role="status">{message}</p></details>
}
