"use client";

import {useRef,useState} from "react";
import {readProposals,type Destination,type Proposal} from "@/lib/studio-content";
import {api} from "@/lib/api";
import {publicMediaUrl} from "@/lib/media-url";

export async function uploadContentImage(file:File){
  const body=new FormData();
  body.set("file",file);
  const media=await api<{url:string}>("/admin/content/media",{method:"POST",body});
  return publicMediaUrl(media.url);
}

export function StudioContent({target,onApply,lock}:{target:Destination;onApply:(changes:Record<string,string>)=>void;lock:(busy:boolean)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [rows,setRows]=useState<Proposal[]>([]);
  const [chosen,setChosen]=useState<string[]>([]);
  const [error,setError]=useState("");
  const [working,setWorking]=useState(false);
  const uploaded=useRef(new Map<string,string>());
  async function review(file:File){
    setError("");setRows([]);setChosen([]);uploaded.current.clear();
    dialog.current?.showModal();
    setWorking(true);
    try{
      if(file.size>13*1024*1024)throw Error("حجم فایل بیش از ۱۳ مگابایت است.");
      const next=readProposals(await file.text(),target);
      setRows(next);
      if(!next.length)setError("محتوای این بخش از قبل یکسان است.");
    }catch(e){setError(e instanceof Error?e.message:"خواندن فایل ممکن نشد.")}
    finally{setWorking(false)}
  }
  async function apply(){
    setWorking(true);lock(true);setError("");
    try{
      const changes:Record<string,string>={};
      for(const row of rows.filter(r=>chosen.includes(r.key))){
        if(row.file&&!uploaded.current.has(row.key))
          uploaded.current.set(row.key,await uploadContentImage(row.file));
        changes[row.key]=uploaded.current.get(row.key)??row.value;
      }
      onApply(changes);
      dialog.current?.close();
    }catch(e){setError((e instanceof Error?e.message:"بارگذاری ناموفق بود.")+" تغییرات اعمال نشد. عکس‌های بارگذاری‌شده در کتابخانه می‌مانند.")}
    finally{lock(false);setWorking(false)}
  }
  return <details>
    <summary>دریافت تغییرات از استودیو</summary>
    <label>فایل تغییرات همین بخش
      <input type="file" accept=".json" onChange={event=>{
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
        <p>فعلی · <bdi>{row.current||"خالی"}</bdi></p>
        {row.file?<img src={row.value} alt="عکس پیشنهادی" style={{maxHeight:160,maxWidth:"100%"}}/>:
          <p>پیشنهادی · <bdi>{row.value||"خالی"}</bdi></p>}
      </div>)}
      {error&&<p role="alert">{error}</p>}
      <button type="button" className="inventory-primary" disabled={working||!chosen.length} onClick={()=>void apply()}>اعمال موارد انتخابی</button>
      <button type="button" className="secondary" disabled={working} onClick={()=>dialog.current?.close()}>انصراف</button>
    </dialog>
  </details>
}
