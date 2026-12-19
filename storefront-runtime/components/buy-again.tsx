"use client";
import {Price} from "@commerce/storefront-contract/price";
import {useRef,useState} from "react";
import {api} from "@/lib/api";
type Preview={token:string;lines:{name:string;old:number;price:number;requested:number;add:number}[]};
export function BuyAgain({id}:{id:string}){
 const [preview,setPreview]=useState<Preview>();
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const key=useRef("");
 async function run(apply:boolean){
  setBusy(true);setMessage("");
  try{
   const path=`/orders/${id}/reorder`;
   if(apply){await api(path,{method:"POST",headers:{"Idempotency-Key":key.current},body:JSON.stringify({token:preview?.token})});location.assign("/cart")}
   else{key.current=crypto.randomUUID();setPreview(await api<Preview>(path))}
  }catch(e){setMessage(e instanceof Error?e.message:"دریافت سبد انجام نشد.")}finally{setBusy(false)}
 }
 return <div><button disabled={busy} onClick={()=>void run(false)}>خرید دوباره</button>{preview&&<section><h3>پیش‌نمایش افزودن به سبد فعلی</h3>{preview.lines.map((line,i)=><p key={i}>{line.name} · {line.add} از {line.requested} قابل افزودن · {line.price?<Price amount={line.price}/>:"ناموجود"} {line.price!==line.old&&line.price>0&&<> (قیمت قبلی <Price amount={line.old}/>)</>}</p>)}<button disabled={busy||!preview.lines.some(l=>l.add)} onClick={()=>void run(true)}>تأیید و مشاهده سبد</button><button disabled={busy} onClick={()=>setPreview(undefined)}>انصراف</button></section>}<span role="status">{message}</span></div>
}
