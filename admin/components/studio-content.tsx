"use client";

import {useRef,useState} from "react";
import {readProposals,type Destination,type Proposal} from "@/lib/studio-content";
import {uploadAdminImage} from "@/lib/admin-media";
import {publicMediaUrl} from "@/lib/media-url";

export async function uploadContentImage(file:File){
  return publicMediaUrl(await uploadAdminImage(file,"/admin/content/media"));
}

export function StudioContent({target,onApply,lock}:{target:Destination;onApply:(changes:Record<string,string|null>)=>void;lock:(busy:boolean)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [rows,setRows]=useState<Proposal[]>([]);
  const [chosen,setChosen]=useState<string[]>([]);
  const [error,setError]=useState("");
  const [working,setWorking]=useState(false);
  const latestTarget=useRef(target);latestTarget.current=target;
  const reviewed=useRef("");
  const fingerprint=(value:Destination)=>JSON.stringify([value.theme,value.version,value.kind,value.pageKey,value.id,value.type,value.settings,value.fields]);
  const uploaded=useRef(new Map<string,string>());
  async function review(file:File){
    if(working)return;
    setError("");setRows([]);setChosen([]);uploaded.current.clear();
    dialog.current?.showModal();
    setWorking(true);
    try{
      if(file.size>13*1024*1024)throw Error("حجم فایل بیش از ۱۳ مگابایت است.");
      const next=readProposals(await file.text(),target);
      reviewed.current=fingerprint(target);setRows(next);
      if(!next.length)setError("محتوای این بخش از قبل یکسان است.");
    }catch(e){setError(e instanceof Error?e.message:"خواندن فایل ممکن نشد.")}
    finally{setWorking(false)}
  }
  async function apply(){
    if(working||!chosen.length)return;
    if(fingerprint(latestTarget.current)!==reviewed.current){setError("محتوای بخش پس از بررسی فایل تغییر کرده است. فایل را دوباره انتخاب و مقایسه کنید.");return}
    const selected=rows.filter(row=>chosen.includes(row.key));
    if(selected.some(row=>row.conflict)&&!confirm("برخی موارد با محتوای فعلی فروشگاه متفاوت‌اند. موارد انتخاب‌شده جایگزین یا به طرح اصلی برگردانده شوند؟"))return;
    setWorking(true);lock(true);setError("");
    try{
      const changes:Record<string,string|null>={};
      for(const row of selected){
        if(row.inherit){changes[row.key]=null;continue}
        if(row.file&&!uploaded.current.has(row.key))
          uploaded.current.set(row.key,await uploadContentImage(row.file));
        if(row.images){
          const values:Record<string,string>[]=JSON.parse(row.value);
          for(const image of row.images){const key=row.key+':'+image.row+':'+image.key;if(!uploaded.current.has(key))uploaded.current.set(key,await uploadContentImage(image.file));values[image.row][image.key]=uploaded.current.get(key)!}
          const value=JSON.stringify(values);if([...value].length>12000)throw Error('حجم فهرست بیش از حد مجاز است.');changes[row.key]=value;
        }else changes[row.key]=uploaded.current.get(row.key)??row.value;
      }
      if(fingerprint(latestTarget.current)!==reviewed.current)throw Error("بخش هنگام بارگذاری تصاویر تغییر کرده است. فایل را دوباره بررسی کنید.");
      onApply(changes);
      dialog.current?.close();
    }catch(e){setError((e instanceof Error?e.message:"بارگذاری ناموفق بود.")+" تغییرات اعمال نشد. عکس‌های بارگذاری‌شده در کتابخانه می‌مانند.")}
    finally{lock(false);setWorking(false)}
  }
  return <details>
    <summary>دریافت تغییرات از استودیو</summary>
    <label>فایل تغییرات همین بخش
      <input type="file" accept=".json" disabled={working} onChange={event=>{
        const file=event.target.files?.[0];event.target.value="";
        if(file)void review(file);
      }}/>
    </label>
    <dialog ref={dialog} onCancel={e=>{if(working)e.preventDefault()}} onClose={()=>setRows([])}
      aria-label="بررسی تغییرات استودیو" style={{width:"min(94vw,560px)",margin:"auto",border:0,borderRadius:16,padding:20,overflowWrap:"anywhere"}}>
      <h3>بررسی تغییرات استودیو</h3>
      <p>فقط موارد انتخابی وارد فرم می‌شوند. عکس‌های انتخابی هنگام اعمال در کتابخانه ذخیره می‌شوند.</p>
      {rows.map(row=><div key={row.key} style={{paddingBlock:12,borderBottom:"1px solid #ddd"}}>
        <label style={{display:"flex",alignItems:"center",gap:8}}>
          <input type="checkbox" style={{width:18,height:18}} disabled={working} checked={chosen.includes(row.key)}
            onChange={e=>setChosen(e.target.checked?[...chosen,row.key]:chosen.filter(k=>k!==row.key))}/>
          <b>{row.label}</b>
        </label>
        {row.conflict&&<strong style={{color:"#994600"}}>مقدار فروشگاه با نسخهٔ اولیهٔ طراح فرق دارد. انتخاب این مورد آن را جایگزین می‌کند.</strong>}
        <p>فعلی · <bdi>{row.currentPresent===false?"از طرح اصلی":row.type==="list"?"فهرست فعلی؛ برای بررسی جزئیات فرم همین بخش را باز کنید.":row.current||"خالی"}</bdi></p>
        {row.inherit?<p>پیشنهادی · حذف مقدار ویرایش‌شده و استفاده از مقدار اصلی طراحی</p>:row.file?<img src={row.value} alt="عکس پیشنهادی" style={{maxHeight:160,maxWidth:"100%"}}/>:
          <p>پیشنهادی · <bdi>{row.type==="list"?`${JSON.parse(row.value).length.toLocaleString("fa-IR")} مورد پیشنهادی؛ ${row.images?.length??0} تصویر تازه`:row.value||"خالی"}</bdi></p>}
      </div>)}
      {error&&<p role="alert">{error}</p>}
      <button type="button" className="inventory-primary" disabled={working||!chosen.length} onClick={()=>void apply()}>اعمال موارد انتخابی</button>
      <button type="button" className="secondary" disabled={working} onClick={()=>dialog.current?.close()}>انصراف</button>
    </dialog>
  </details>
}
