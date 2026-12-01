"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {api} from '@/lib/api';
type Entry={id:string;package:{label:string;version:string;image:string;digest:string;platform:string};state:string;operation:string;scope:string[];message:string;preview_url:string};
const labels:Record<string,string>={uploaded:'بارگذاری‌شده',prepare:'در صف آماده‌سازی',preparing:'در حال آماده‌سازی',ready:'آماده پیش‌نمایش',activate:'در صف فعال‌سازی',active:'فعال',failed:'ناموفق',rollback:'در صف بازگشت',reverted:'بازگردانده‌شده',superseded:'نسخه قبلی'};
export function ThemeImports({canActivate,onChanged}:{canActivate:boolean;onChanged:()=>void}){
 const [items,setItems]=useState<Entry[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [workerOnline,setWorkerOnline]=useState<boolean|null>(null);
 const [specific,setSpecific]=useState<{id:string;key:string;name:string}[]>([]);
 const [scopes,setScopes]=useState<Record<string,string[]>>({}),[confirm,setConfirm]=useState<{id:string;action:string}|null>(null);
 const pending=useRef(false),previous=useRef<Record<string,string>>({}),changed=useRef(onChanged);
 changed.current=onChanged;
 const load=useCallback(async(signal?:AbortSignal)=>{
  const [entries,status]=await Promise.all([api<Entry[]>('/admin/storefront/imports',{signal}),api<{online:boolean}>('/admin/storefront/imports/status',{signal})]);
  setWorkerOnline(status.online);
  pending.current=entries.some(i=>!!i.operation||i.state==='preparing');
  if(entries.some(i=>previous.current[i.id]&&previous.current[i.id]!==i.state&&['active','reverted'].includes(i.state)))changed.current();
  previous.current=Object.fromEntries(entries.map(i=>[i.id,i.state]));setItems(entries);
 },[]);
 useEffect(()=>{
  const abort=new AbortController();let running=false;
  const refresh=async()=>{if(running||document.hidden)return;running=true;try{await load(abort.signal)}catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'دریافت وضعیت انجام نشد.')}finally{running=false}};
  void refresh();
  api<{id:string;key:string;name:string}[]>('/admin/storefront/templates',{signal:abort.signal}).then(setSpecific).catch(()=>undefined);
  const timer=setInterval(()=>{if(pending.current)void refresh()},5000);
  const visible=()=>{if(!document.hidden)void refresh()};document.addEventListener('visibilitychange',visible);
  return()=>{abort.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visible)};
 },[load]);
 async function send(path:string,body:BodyInit,binary=false){
  setBusy(true);setError('');try{await api('/admin/storefront/imports'+path,{method:'POST',body,headers:{'Content-Type':binary?'application/zip':'application/json'}});setConfirm(null);await load()}
  catch(e){setError(e instanceof Error?e.message:'عملیات انجام نشد.')}finally{setBusy(false)}
 }
 function preview(value:string){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null}catch{return null}}
 return <details className="sf-theme-imports"><summary>قالب‌های فروشگاه و نصب بسته جدید</summary><div className="sf-theme-imports-body">
 <p>بسته آماده قالب را وارد کنید؛ پس از آماده‌سازی و مشاهده پیش‌نمایش، صفحه‌های موردنظر را فعال کنید.</p>
 <div className="sf-theme-imports-actions"><label className="secondary">انتخاب بسته قالب<input type="file" accept="application/zip,.zip" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f){if(f.size>3*1024*1024)setError('حجم بسته باید حداکثر ۳ مگابایت باشد.');else void send('',f,true)}e.target.value=''}}/></label><button type="button" className="secondary" disabled={busy} onClick={()=>void load().catch(e=>setError(e.message))}>تازه‌سازی وضعیت</button></div>
 {workerOnline===false&&<p role="status">سرویس آماده‌سازی قالب در دسترس نیست. بسته ذخیره می‌شود؛ ادامه عملیات پس از راه‌اندازی سرویس استقرار انجام خواهد شد.</p>}
 {error&&<p role="alert" className="sf-builder-feedback">{error}</p>}
 {!items.length&&<p>هنوز بسته‌ای وارد نشده است.</p>}
 {items.map(i=><article key={i.id} className="sf-theme-import-card"><div className="sf-theme-imports-actions"><strong>{i.package.label}</strong><span>{i.package.version}</span><span role="status">{labels[i.state]||i.state}{i.operation&&' · '+(labels[i.operation]||i.operation)}</span></div>
 {i.message&&<p role="status">{i.message}</p>}
 <details><summary>مشخصات نسخه</summary><code dir="ltr">{i.package.image}@{i.package.digest}</code><p>{i.package.platform}</p></details>
 {i.preview_url&&i.state==='ready'&&preview(i.preview_url)&&<a className="secondary" href={preview(i.preview_url)!} target="_blank" rel="noreferrer">مشاهده پیش‌نمایش</a>}
 {i.state==='ready'&&canActivate&&<fieldset disabled={busy||!!i.operation}><legend>صفحه‌های موردنظر</legend>{[...Object.entries({home:'پیش‌فرض خانه',product:'پیش‌فرض محصول',category:'پیش‌فرض دسته‌بندی'}),...specific.filter(t=>t.key!=='default').map(t=>[t.id,t.name+' ('+t.key+')'])].map(([kind,title])=><label key={kind}><input type="checkbox" checked={(scopes[i.id]||[]).includes(kind)} onChange={e=>setScopes({...scopes,[i.id]:e.target.checked?[...(scopes[i.id]||[]),kind]:(scopes[i.id]||[]).filter(k=>k!==kind)})}/>{title}</label>)}</fieldset>}
 {canActivate&&['uploaded','failed','ready','active'].includes(i.state)&&<button type="button" className="secondary" disabled={busy||!!i.operation||(i.state==='ready'&&!scopes[i.id]?.length)} onClick={()=>{const action=i.state==='ready'?'activate':i.state==='active'?'rollback':'prepare';if(action==='prepare')void send('/'+i.id+'/'+action,JSON.stringify({scope:[]}));else setConfirm({id:i.id,action})}}>{i.state==='ready'?'فعال‌سازی صفحه‌های انتخاب‌شده':i.state==='active'?'بازگشت به نسخه قبلی':'آماده‌سازی'}</button>}
 {confirm?.id===i.id&&<div className="sf-builder-confirm"><p>{confirm.action==='activate'?'قالب جدید برای صفحه‌های انتخاب‌شده فعال شود؟':'قالب و انتشار صفحه‌ها به نسخه قبلی برگردند؟'}</p><button className="inventory-primary" disabled={busy} onClick={()=>void send('/'+i.id+'/'+confirm.action,JSON.stringify({scope:scopes[i.id]||[]}))}>تأیید</button><button className="secondary" disabled={busy} onClick={()=>setConfirm(null)}>انصراف</button></div>}
 </article>)}
 </div></details>;
}
