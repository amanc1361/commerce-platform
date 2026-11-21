"use client";
import {useEffect,useState} from "react";
import {api} from "@/lib/api";

type Row={attribute_id:string;name:string;selected:boolean;is_filterable:boolean;required:boolean;position:number};
export function CategoryAttributeSettings({id}:{id:string}){
  const [rows,setRows]=useState<Row[]>();
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    api<Row[]>(`/admin/categories/${id}/attributes`,{signal:controller.signal}).then(setRows).catch(()=>{if(!controller.signal.aborted)setMessage("ویژگی‌ها دریافت نشدند.");});
    return ()=>controller.abort();
  },[id]);
  async function save(){
    if(!rows)return;
    setBusy(true);
    try{
      const attributes=rows.filter(row=>row.selected).map(({attribute_id,required,position})=>({attribute_id,required,position}));
      await api(`/admin/categories/${id}/attributes`,{method:"PUT",body:JSON.stringify({attributes})});
      setMessage("ویژگی‌های دسته ذخیره شدند.");
    }catch{setMessage("ذخیره انجام نشد.");}finally{setBusy(false);}
  }
  return <section className="integration-card"><h3>فیلترهای تخصصی دسته</h3>
    <fieldset disabled={busy}>{rows?.filter(row=>row.is_filterable).map(row=><label key={row.attribute_id}><input type="checkbox" checked={row.selected} onChange={e=>setRows(rows.map(v=>v.attribute_id===row.attribute_id?{...v,selected:e.target.checked}:v))}/>{row.name}{row.selected&&<span> · {row.required?"الزامی":"اختیاری"}</span>}</label>)}{rows?.filter(row=>row.selected && row.is_filterable).map(row=><label key={"required-"+row.attribute_id}><input type="checkbox" checked={row.required} onChange={e=>setRows(rows.map(v=>v.attribute_id===row.attribute_id?{...v,required:e.target.checked}:v))}/> {row.name} برای تکمیل اطلاعات کالا الزامی است</label>)}</fieldset>
    {rows&&!rows.some(row=>row.is_filterable)&&<p>ابتدا یک ویژگی قابل فیلتر در مدیریت محصول تعریف کنید.</p>}
    <footer><p role="status">{message}</p><button type="button" disabled={!rows||busy} onClick={save}>ذخیرهٔ فیلترها</button></footer>
  </section>;
}
