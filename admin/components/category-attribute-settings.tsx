"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {useEffect,useState} from "react";
import {useNavigationGuard} from "./admin-navigation-guard";
import {api} from "@/lib/api";

type Row={attribute_id:string;name:string;selected:boolean;is_filterable:boolean;required:boolean;position:number};
type Preset={id:string;name:string;fields:{code:string;name:string;unit?:string;options?:string[]}[]};

export function CategoryAttributeSettings({id}:{id:string}){
  const [rows,setRows]=useState<Row[]>();
  const [savedRows,setSavedRows]=useState<Row[]>();
  const [presets,setPresets]=useState<Preset[]>([]);
  const [preset,setPreset]=useState<Preset>();
  const [codes,setCodes]=useState<string[]>([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [dirty,setDirty]=useState(false);
  useNavigationGuard(dirty,busy);
  const [revision,reload]=useState(0);
  const endpoint=`/admin/categories/${id}`;
  useEffect(()=>{
    const controller=new AbortController();
    const signal=controller.signal;
    api<Row[]>(endpoint+"/attributes",{signal}).then(value=>{setRows(value);setSavedRows(value)}).catch(()=>{if(!signal.aborted)setMessage("ویژگی‌ها دریافت نشدند.");});
    api<Preset[]>("/admin/category-presets",{signal}).then(setPresets).catch(()=>{if(!signal.aborted)setMessage("الگوهای آماده در دسترس نیستند.");});
    return ()=>controller.abort();
  },[endpoint,revision]);
  async function apply(){
    if(!preset || !codes.length || dirty || busy)return;
    setBusy(true);
    try{
      const result=await api<{added:number}>(endpoint+"/presets",{method:"POST",body:JSON.stringify({preset:preset.id,codes})});
      setMessage(result.added ? result.added.toLocaleString("fa-IR")+" ویژگی به فرم محصول این دسته اضافه شد." : "ویژگی‌های انتخابی قبلاً اضافه شده‌اند.");
      setRows(undefined);setPreset(undefined);setCodes([]);reload(v=>v+1);
    }catch(error){setMessage(error instanceof Error?error.message:"افزودن ویژگی‌ها انجام نشد.");}
    finally{setBusy(false);}
  }
  async function save(){
    if(!rows)return;
    setBusy(true);
    try{
      const attributes=rows.filter(row=>row.selected).map(({attribute_id,required,position})=>({attribute_id,required,position}));
      await api(endpoint+"/attributes",{method:"PUT",body:JSON.stringify({attributes})});
      setSavedRows(rows);setDirty(false);setMessage("ویژگی‌های دسته ذخیره شدند.");
    }catch{setMessage("ذخیره انجام نشد.");}finally{setBusy(false);}
  }
  function patch(row:Row,changes:Partial<Row>){
    setRows(current=>current?.map(v=>v.attribute_id===row.attribute_id?{...v,...changes}:v));
    setDirty(true);setMessage("");
  }
  return <section className="integration-card category-fields">
    {rows&&savedRows&&<AdminDraftRecovery id={`category-fields:${id}`} label="مشخصات دسته" value={rows} baseline={savedRows} dirty={dirty} busy={busy} restore={v=>{setRows(v);setDirty(true)}}/>}

    <h3>مشخصات فرم محصول</h3>
    <p>وقتی این دسته را برای کالای جدید انتخاب کنید، مشخصات زیر به فرم اضافه می‌شوند.</p>
    {presets.length>0&&<fieldset disabled={busy||!rows||dirty}>
      <label>الگوی آماده
        <select value={preset?.id??""} onChange={e=>{
          const next=presets.find(p=>p.id===e.target.value);
          setPreset(next);setCodes(next?.fields.map(field=>field.code)??[]);setMessage("");
        }}>
          <option value="">انتخاب نوع کالا</option>
          {presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {preset&&<>
        {preset.fields.map(f=><label key={f.code}>
          <input type="checkbox" checked={codes.includes(f.code)} onChange={e=>setCodes(e.target.checked?[...codes,f.code]:codes.filter(c=>c!==f.code))}/>
          {f.name}{f.unit?" ("+f.unit+")":""}{f.options&&<small>{f.options.join("، ")}</small>}
        </label>)}
        <button type="button" disabled={!codes.length} onClick={apply}>افزودن ویژگی‌های انتخابی</button>
      </>}
    </fieldset>}
    {rows&&<fieldset disabled={busy}>
      {rows.filter(row=>row.selected).map(row=><div key={row.attribute_id} className="category-field-row">
        <label><input type="checkbox" checked onChange={()=>patch(row,{selected:false,required:false})}/>{row.name}</label>
        <label><input type="checkbox" checked={row.required} onChange={e=>patch(row,{required:e.target.checked})}/>الزامی برای انتشار</label>
      </div>)}
      {rows.some(row=>!row.selected)&&<details><summary>انتخاب از ویژگی‌های موجود</summary>
        {rows.filter(row=>!row.selected).map(row=><label key={row.attribute_id}><input type="checkbox" checked={false} onChange={()=>patch(row,{selected:true})}/>{row.name}</label>)}
      </details>}
      {dirty&&<button type="button" onClick={save}>ذخیره تغییرات ویژگی‌ها</button>}
    </fieldset>}
    <p role="status">{message}</p>
  </section>;
}
