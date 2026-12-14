"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import {AdminMoneyInput} from "./admin-money-input";
import { api } from "@/lib/api";
import { formatToman } from "@/lib/format";

type Wallet = {enabled:boolean;balance:number;entries:{id:number;amount:number;reason:string;created_at:string}[]};
export function CustomerWallet({customer,manage=false,settings=false}:{customer?:string;manage?:boolean;settings?:boolean}){
  const [wallet,setWallet]=useState<Wallet>();
  const [page,setPage]=useState(0);
  const [revision,refresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const attempt=useRef({payload:"",key:""});
  const path=customer ? `/admin/customers/${customer}/wallet` : "/wallet";
  useEffect(()=>{
    const controller=new AbortController();
    api<Wallet>(path+"?offset="+page*25,{signal:controller.signal}).then(setWallet).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت کیف پول انجام نشد.")});
    return ()=>controller.abort();
  },[path,page,revision]);
  async function credit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!manage)return;
    const form=event.currentTarget;
    const values=new FormData(form);
    const amount=Number(values.get("amount"));
    const reason=String(values.get("reason")??"").trim();
    if(!Number.isSafeInteger(amount)||amount<=0||!reason){setMessage("مبلغ و دلیل واریز را بررسی کنید.");return}
    const payload=JSON.stringify({amount,reason});
    if(attempt.current.payload!==payload)attempt.current={payload,key:crypto.randomUUID()};
    setBusy(true);
    try{
      await api(path,{method:"POST",headers:{"Idempotency-Key":attempt.current.key},body:payload});
      attempt.current={payload:"",key:""};form.reset();setPage(0);refresh(n=>n+1);setMessage("اعتبار ثبت شد.");
    }catch(e){setMessage(e instanceof Error?e.message:"ثبت اعتبار انجام نشد.")}finally{setBusy(false)}
  }
  async function toggle(){
    setBusy(true);
    try{await api("/admin/wallet/settings",{method:"PUT",body:JSON.stringify({enabled:!wallet?.enabled})});refresh(n=>n+1)}
    catch(e){setMessage(e instanceof Error?e.message:"ذخیره انجام نشد.")}finally{setBusy(false)}
  }
  if(!wallet)return message?<p role="status">{message}</p>:null;
  if(!settings&&!wallet.enabled&&!wallet.balance&&!wallet.entries.length)return null;
  return <section className="account-panel"><h2>کیف پول</h2>{settings?<button type="button" disabled={busy} onClick={toggle}>{wallet.enabled?"غیرفعال کردن کیف پول":"فعال کردن کیف پول"}</button>:<>
    <p>مانده اعتبار <strong>{formatToman(wallet.balance)}</strong></p>
    {wallet.entries.slice(0,25).map(row=><p key={row.id}><time>{new Date(row.created_at).toLocaleDateString("fa-IR")}</time> · {row.reason} · {row.amount<0?"برداشت":"واریز"} {formatToman(Math.abs(row.amount))}</p>)}
    {(page>0||wallet.entries.length>25)&&<div><button disabled={!page} onClick={()=>setPage(page-1)}>قبلی</button><button disabled={wallet.entries.length<=25} onClick={()=>setPage(page+1)}>بعدی</button></div>}
    {manage&&wallet.enabled&&<form key={revision} className="address-form" onSubmit={credit}><label>افزایش اعتبار<AdminMoneyInput name="amount" label="افزایش اعتبار" required min={1}/></label><label>دلیل واریز<input required name="reason"/></label><button disabled={busy}>ثبت اعتبار</button></form>}
  </>}<p role="status">{message}</p></section>
}
