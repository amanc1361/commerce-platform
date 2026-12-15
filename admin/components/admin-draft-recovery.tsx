"use client";
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import type {DraftCompletion} from "@/lib/admin-draft-events";
import {productAccount} from "@/lib/product-recovery";
import {DraftConflict,draftFingerprint,readAdminDraft,writeAdminDraft,type AdminDraft} from "@/lib/admin-drafts";

const Owner=createContext<{id:string|undefined;permissions:string[]}>({id:undefined,permissions:[]});
export function AdminDraftProvider({children,permissions}:{children:ReactNode;permissions:string[]}){
 const [owner,setOwner]=useState<string>();
 useEffect(()=>{let active=true;productAccount().then(id=>{if(active)setOwner(id)}).catch(()=>{if(active)setOwner("")});return()=>{active=false}},[]);
 return <Owner.Provider value={{id:owner,permissions}}>{children}</Owner.Provider>;
}
// Remount per entity so a slow request can never recover into a different record.
export function AdminDraftRecovery<T>(props:{id:string;label:string;value:T;baseline:unknown;dirty:boolean;enabled?:boolean;busy?:boolean;restore:(value:T)=>void}){
 const account=useContext(Owner),owner=account.id;
 const prefix=props.id.split(":")[0];
 const permission=prefix.startsWith("product")||prefix.startsWith("variant")||["brand","category","category-fields","variant"].includes(prefix)?"catalog.write":prefix==="promotion"?"promotions.write":["manual-order","shipment","service-fulfillment"].includes(prefix)?"orders.write":prefix==="review"?"reviews.write":prefix==="role"?"roles.write":prefix==="user-access"?"users.write":["shipping-method","store-profile","external-mapping"].includes(prefix)?"settings.write":"content.write";
 if(props.enabled===false||!account.permissions.includes(permission))return null;
 return owner===undefined?null:!owner?<p role="status">ذخیرهٔ محلی فرم در دسترس نیست؛ تا ذخیره در فروشگاه صفحه را باز نگه دارید.</p>:<DraftEntry key={owner+":"+props.id} {...props} owner={owner}/>;
}
function DraftEntry<T>({owner,id,label,value,baseline,dirty,busy,restore}:{owner:string;id:string;label:string;value:T;baseline:unknown;dirty:boolean;busy?:boolean;restore:(value:T)=>void}){
 const [pending,setPending]=useState<AdminDraft<T>>();
 const [ready,setReady]=useState(false),[notice,setNotice]=useState("");
 const revision=useRef<string|undefined>(undefined),owned=useRef(false),stopped=useRef(false);
 const queue=useRef(Promise.resolve());
 const completed=useRef(false);
 const latest=useRef({value,baseline:draftFingerprint(baseline),dirty});
 latest.current={value,baseline:draftFingerprint(baseline),dirty};
 const signature=draftFingerprint(value),base=draftFingerprint(baseline);
 useEffect(()=>{
  let active=true;
  readAdminDraft<T>(owner,id).then(row=>{if(active){revision.current=row?.revision;setPending(row);setReady(true)}}).catch(()=>{if(active){stopped.current=true;setNotice("خواندن پیش‌نویس محلی ممکن نشد. تا ذخیره در فروشگاه صفحه را باز نگه دارید.")}});
  return()=>{active=false};
 },[owner,id]);
 useEffect(()=>{
  const finish=(event:Event)=>{
   const detail=(event as CustomEvent<DraftCompletion>).detail;
   if(detail.id!==id)return;
   completed.current=true;
   const task=queue.current.then(async()=>{
    const row=await writeAdminDraft(owner,id,revision.current);
    revision.current=row?.revision;owned.current=false;setPending(undefined);setNotice("");
   }).catch(()=>{setNotice("اطلاعات در فروشگاه ذخیره شد، اما پاک‌کردن پیش‌نویس محلی ممکن نشد.")});
   queue.current=task;detail.tasks.push(task);
  };
  if(ready)window.addEventListener("commerce-admin-draft-complete",finish);
  return()=>window.removeEventListener("commerce-admin-draft-complete",finish);
 },[ready,owner,id]);
 useEffect(()=>{
  if(!dirty)completed.current=false;
  if(!ready||pending||stopped.current||completed.current)return;
  const persist=()=>{
   const snapshot=latest.current;
   queue.current=queue.current.then(async()=>{
    if(stopped.current||completed.current||(!snapshot.dirty&&!owned.current))return;
    const row=await writeAdminDraft(owner,id,revision.current,snapshot.dirty?snapshot.value:undefined,snapshot.baseline);
    revision.current=row?.revision;owned.current=!!row;
    setNotice(row?"پیش‌نویس در همین مرورگر تا ۲۴ ساعت از آخرین تغییر قابل بازیابی است.":"");
   }).catch(error=>{
    if(error instanceof DraftConflict)stopped.current=true;
    setNotice(error instanceof DraftConflict?"این پیش‌نویس در پنجره دیگری تغییر کرده است. برای دریافت نسخه تازه، صفحه را دوباره باز کنید.":"ذخیرهٔ محلی ممکن نشد؛ تا ذخیره در فروشگاه این صفحه را باز نگه دارید.");
   });
  };
  // Start the IndexedDB write on every edit, rather than waiting for unload.
  persist();
  const hide=()=>{if(document.hidden)persist()};
  document.addEventListener("visibilitychange",hide);
  return()=>document.removeEventListener("visibilitychange",hide);
 },[ready,pending,signature,base,dirty,owner,id]);
 async function discard(){
  if(!pending||busy||!window.confirm("فقط پیش‌نویس این فرم از مرورگر حذف شود؟ اطلاعات فروشگاه تغییر نمی‌کند."))return;
  try{await writeAdminDraft(owner,id,revision.current);revision.current=undefined;setPending(undefined);setNotice("")}
  catch{stopped.current=true;setNotice("حذف پیش‌نویس ممکن نشد. صفحه را دوباره باز کنید.")}
 }
 function recover(){
  if(!pending||busy)return;
  if(pending.baseline!==base&&!window.confirm("اطلاعات فروشگاه پس از تهیه این پیش‌نویس تغییر کرده است. پیش‌نویس فقط در فرم باز می‌شود؛ پیش از ذخیره، تفاوت‌ها را بررسی کنید. بازیابی شود؟"))return;
  if(dirty&&!window.confirm("تغییرات فعلی فرم با پیش‌نویس مرورگر جایگزین شوند؟"))return;
  owned.current=true;restore(pending.value);setPending(undefined);
  setNotice("پیش‌نویس بازیابی شد. هنوز در فروشگاه ذخیره نشده است.");
 }
 if(!pending&&!notice)return null;
 return <aside className="admin-draft-recovery" aria-label={`پیش‌نویس ${label}`}>
  {pending?<><strong>پیش‌نویس ذخیره‌نشدهٔ {label}</strong><p>تا {new Date(pending.expires).toLocaleString("fa-IR",{dateStyle:"short",timeStyle:"short"})} در همین مرورگر قابل بازیابی است. بازیابی هیچ عملیاتی را در فروشگاه ثبت نمی‌کند.</p><div><button type="button" disabled={busy} onClick={recover}>بازیابی پیش‌نویس</button><button type="button" disabled={busy} onClick={()=>void discard()}>حذف پیش‌نویس محلی</button></div></>:<p role="status">{notice}</p>}
 </aside>;
}
