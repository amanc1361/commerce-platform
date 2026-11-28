"use client";

import {useEffect,useState} from "react";
import {api} from "@/lib/api";
import {publicMediaUrl} from "@/lib/media-url";

export function EditorialImagePicker({onPick,disabled}:{onPick:(url:string)=>void;disabled?:boolean}) {
  const [open,setOpen]=useState(false);
  const [offset,setOffset]=useState(0);
  const [images,setImages]=useState<string[]>([]);
  const [status,setStatus]=useState("");
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    setStatus("در حال دریافت تصاویر…");
    api<string[]>(`/admin/content/media-library?offset=${offset}`,{signal:controller.signal})
      .then(items=>{if(!controller.signal.aborted){setImages(items);setStatus(items.length?"":"تصویری در این صفحه نیست.")}})
      .catch(()=>{if(!controller.signal.aborted){setImages([]);setStatus("دریافت تصاویر انجام نشد.")}});
    return ()=>controller.abort();
  },[open,offset]);
  return <div className="editorial-image-picker">
    <button type="button" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(value=>!value)}>کتابخانه تصاویر</button>
    {open&&<><p role="status">{status}</p><div className="editorial-image-grid">
      {images.map((url,index)=><button key={url} type="button" disabled={disabled} aria-label={`انتخاب تصویر ${offset+index+1}`} onClick={()=>{onPick(url);setOpen(false)}}>
        <img src={publicMediaUrl(url)} alt="" loading="lazy"/>
      </button>)}
    </div><div className="admin-pager">
      {offset>0&&<button type="button" onClick={()=>setOffset(value=>value-100)}>صفحه قبل</button>}
      {images.length===100&&<button type="button" onClick={()=>setOffset(value=>value+100)}>صفحه بعد</button>}
    </div></>}
  </div>;
}
