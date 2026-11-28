"use client";

import {api} from "@/lib/api";
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from "react";
import {VariantRowPhotos,type BoundPhoto,type PhotoJob} from "./variant-row-photos";

type Option = {id:string; label:string; value:string};
export type Axis = {id:string; name:string; options:Option[]};
type Variant = {id:string; sku:string; title:string; options:Record<string,string>; price_rial:number|null; on_hand:number};
export type MatrixRow = {
  id:string; sku:string; title:string; option_ids:string[]; previous_price:number|null;
  previous_stock:number; price_rial:number; on_hand:number;
};
type Draft = MatrixRow & {selected:boolean};
const rowKey = (row:MatrixRow) => row.id || signature(row.option_ids);
const signature = (ids:string[]) => [...ids].sort().join(",");

function optionName(value:string){
  return value.normalize("NFKC").replace(/ي|ى/g,"ی").replace(/ك/g,"ک").replace(/[\s\u200c]+/gu," ").trim().toLowerCase();
}

function mergeAxes(axes:Axis[]){
  const groups=new Map<string,Axis>();
  for(const axis of axes){
    const key=optionName(axis.name);
    const previous=groups.get(key);
    const options=new Map([...(previous?.options??[]),...(axis.options??[])].map(option=>[option.id,option]));
    groups.set(key,{...(previous??axis),options:[...options.values()]});
  }
  return [...groups.values()];
}

export function VariantMatrix({axes,variants,prefix,busy,save,media=[],photoRef}:{axes:Axis[];variants:Variant[];prefix:string;busy:boolean;media?:BoundPhoto[];photoRef?:Ref<{photos:()=>PhotoJob[]}>;save?:(rows:MatrixRow[],photos:PhotoJob[])=>Promise<boolean>}) {
  const [chosen,setChosen]=useState<string[]>([]);
  const [drafts,setRows]=useState<Draft[]>([]);
  const [addedAxes,setAddedAxes]=useState<Axis[]>([]);
  const [adding,setAdding]=useState(false);
  const [axisId,setAxisId]=useState("");
  const [query,setQuery]=useState("");
  const [value,setValue]=useState("");
  const [creating,setCreating]=useState(false);
  const valueInput=useRef<HTMLInputElement>(null);
  const axisInput=useRef<HTMLInputElement>(null);
  const restoreValueFocus=useRef(false);
  useEffect(()=>{
    if(!creating&&restoreValueFocus.current){
      restoreValueFocus.current=false;
      valueInput.current?.focus({preventScroll:true});
    }
  },[creating,chosen]);
  const availableAxes=mergeAxes([...axes,...addedAxes]);
  const axis=availableAxes.find(item=>item.id===axisId);
  const matchingAxis=axis??availableAxes.find(item=>optionName(item.name)===optionName(query));
  const existingRows=variants.map((v):Draft=>({
    id:v.id,sku:v.sku,title:v.title,option_ids:Object.values(v.options??{}),previous_price:v.price_rial,
    previous_stock:v.on_hand,price_rial:v.price_rial??0,on_hand:v.on_hand,selected:false,
  }));
  const rows=[...existingRows.map(row=>drafts.find(draft=>draft.id===row.id)??row),...drafts.filter(row=>!row.id)];
  const [notice,setNotice]=useState("");
  const selected = rows.filter(row=>row.selected);

  const [photos,setPhotos]=useState<Record<string,File[]>>({});
  function selectedPhotos(){
    return selected.flatMap(row=>(photos[rowKey(row)] || []).map(file=>({file,title:row.title,sku:row.sku})));
  }
  useImperativeHandle(photoRef,()=>({photos:selectedPhotos}));
  function selectValues(nextChosen:string[],source=availableAxes) {
    const groups=source.map(item=>(item.options??[]).filter(option=>nextChosen.includes(option.id))).filter(group=>group.length);
    const count=groups.reduce((total,group)=>total*group.length,1);
    if(count>200){setNotice("حداکثر ۲۰۰ ترکیب را در یک نوبت اضافه کنید.");return;}
    setChosen(nextChosen);setNotice("");
    const combinations=groups.length ? groups.reduce<Option[][]>((sets,group)=>sets.flatMap(set=>group.map(option=>[...set,option])),[[]]) : [];
    const next=combinations.flatMap(options=>{
      const ids=options.map(option=>option.id);
      if(existingRows.some(row=>signature(row.option_ids)===signature(ids)))return [];
      return [drafts.find(row=>!row.id&&signature(row.option_ids)===signature(ids)) ?? {
        id:"",sku:[prefix,...options.map(option=>option.value)].join("-"),title:options.map(option=>option.label).join(" / "),
        option_ids:ids,previous_price:null,previous_stock:0,price_rial:0,on_hand:0,selected:true,
      }];
    });
    setRows([...drafts.filter(row=>row.id),...next]);
  }
  function patch(index:number,changes:Partial<Draft>){
    const row=rows[index];
    setRows(current=>[...current.filter(item=>rowKey(item)!==rowKey(row)),{...row,...changes}]);
  }
  async function createOption(){
    const label=value.trim();
    if(!label)return;
    restoreValueFocus.current=true;
    setCreating(true);
    let target=matchingAxis;
    try{
      if(!target){
        const name=query.trim();
        if(!name)return;
        const code="variant-"+Array.from(crypto.getRandomValues(new Uint8Array(8)), byte=>byte.toString(16).padStart(2,"0")).join("");
        const {id}=await api<{id:string}>("/admin/attributes",{method:"POST",body:JSON.stringify({name,code,data_type:"option",unit:"",is_filterable:false,is_variant_axis:true,position:0})});
        target={id,name,options:[]};
        setAxisId(id);setAddedAxes(current=>[...current,target!]);
      }
      setAxisId(target.id);
      setQuery(target.name);
      const token=optionName(label);
      const option=target.options.find(item=>optionName(item.value)===token||optionName(item.label)===token);
      const {id}=option??await api<{id:string}>(`/admin/attributes/${target.id}/options`,{method:"POST",body:JSON.stringify({label,value:token,position:0})});
      const updated={...target,options:option?target.options:[...target.options,{id,label,value:token}]};
      setAddedAxes(current=>[...current.filter(item=>item.id!==updated.id),updated]);
      selectValues([...new Set([...chosen,id])],[...availableAxes.filter(item=>item.id!==updated.id),updated]);
      setValue("");
    }catch(error){setNotice(error instanceof Error?error.message:"افزودن مقدار انجام نشد.");}
    finally{setCreating(false);}
  }
  async function submit(){
    const changed=selected.filter(row=>!row.id||row.price_rial!==(row.previous_price??0)||row.on_hand!==row.previous_stock);
    const skus=changed.map(row=>row.sku.trim());
    if(new Set(skus).size!==skus.length || changed.some(row=>!row.sku.trim() || !Number.isSafeInteger(row.price_rial) || row.price_rial<=0 ||
      !Number.isSafeInteger(row.on_hand) || row.on_hand<0)){
      setNotice("هر ردیف انتخابی به SKU یکتا، قیمت صحیح مثبت و موجودی صحیح نامنفی نیاز دارد.");return;
    }
    const payload=changed.map(({selected:_,...row})=>row);
    if(save && await save(payload,selectedPhotos())){setRows([]);setChosen([]);setPhotos({});setNotice("ردیف‌های انتخابی ذخیره شدند.")}
    else setNotice("هیچ ردیفی ذخیره نشد. پیام خطای ویرایشگر محصول را بررسی کنید.");
  }
  const canAdd=!!value.trim()&&!!(axis||query.trim());
  const draftRows=selected.map(({selected:_,...row})=>row);
  const activeAxes=availableAxes.filter(item=>item.options.some(option=>chosen.includes(option.id))).sort((a,b)=>chosen.findIndex(id=>a.options.some(option=>option.id===id))-chosen.findIndex(id=>b.options.some(option=>option.id===id)));
  function renderPicker(showType:boolean){
    return (
    <div className="variant-option-picker">
        {showType && <div className="variant-option-field"><label>نوع تنوع<input ref={axisInput} placeholder="مثلاً رنگ، سایز یا حافظه" value={query} onChange={event=>{setQuery(event.target.value);setAxisId("");setValue("");}}/></label>
        {!axis && <div className="variant-option-results variant-suggestions">
          {availableAxes.filter(item=>query.trim()
            ?item.name.toLowerCase().includes(query.trim().toLowerCase())
            :/^(رنگ|سایز|اندازه|رم|حافظه|ظرفیت)$/u.test(item.name)).slice(0,8).map(item=>
              <button type="button" key={item.id} onClick={()=>{setAxisId(item.id);setQuery(item.name);setValue("");requestAnimationFrame(()=>valueInput.current?.focus({preventScroll:true}));}}>{item.name}</button>)}
        </div>}</div>}
        <div className="variant-option-field"><label>مقدار<input ref={valueInput} onKeyDown={event=>{
          if(event.key==="Enter"&&!event.nativeEvent.isComposing){
            event.preventDefault();
            if(canAdd)void createOption();
          }
        }} placeholder="مثلاً مشکی یا ۲۵۶ گیگ" value={value} disabled={!axis&&!query.trim()} onChange={event=>setValue(event.target.value)}/></label>
        {matchingAxis && value.trim() && <div className="variant-option-results variant-suggestions">
          {matchingAxis.options.filter(option=>value.trim()?option.label.toLowerCase().includes(value.trim().toLowerCase()):chosen.includes(option.id)).slice(0,8).map(option=>
            <button type="button" key={option.id} aria-pressed={chosen.includes(option.id)} onClick={()=>{setAxisId(matchingAxis.id);setQuery(matchingAxis.name);restoreValueFocus.current=true;selectValues(chosen.includes(option.id)?chosen.filter(id=>id!==option.id):[...chosen,option.id]);setValue("");}}>{option.label}</button>)}
        </div>}</div>
        <button type="button" className="variant-option-add" disabled={!canAdd} onClick={()=>void createOption()}>افزودن</button>
    </div>);
  }
  return <section id="variant-matrix" className="admin-subsection variant-matrix">
    {!save && <input type="hidden" name="variant_rows" value={JSON.stringify(draftRows)}/>}
    <fieldset disabled={busy||creating} onKeyDown={event=>{
      if(event.key==="Enter"&&event.target instanceof HTMLInputElement&&["text","number"].includes(event.target.type)){
        event.preventDefault();
      }
    }}>
      <div className="variant-axis-list">
        {activeAxes.map(item=><div className="variant-option-bar variant-axis-row" key={item.id}>
          <strong>{item.name}</strong>
          <div className="variant-option-results variant-picked">{item.options.filter(option=>chosen.includes(option.id)).map(option=>
            <button type="button" key={option.id} onClick={()=>selectValues(chosen.filter(id=>id!==option.id))}
              aria-label={`برداشتن ${item.name}: ${option.label}`}>{option.label} ×</button>)}</div>
          {adding&&axisId===item.id ? renderPicker(false) :
            <button type="button" onClick={()=>{setAdding(true);setAxisId(item.id);setQuery(item.name);setValue("");requestAnimationFrame(()=>valueInput.current?.focus({preventScroll:true}));}}>افزودن مقدار</button>}
        </div>)}
        {adding&&!activeAxes.some(item=>item.id===axisId) && <div className="variant-option-bar">{renderPicker(true)}</div>}
        <button type="button" className="variant-new-axis" onClick={()=>{
          setAdding(true);setAxisId("");setQuery("");setValue("");
          requestAnimationFrame(()=>axisInput.current?.focus({preventScroll:true}));
        }}>＋ افزودن نوع تنوع</button>
      </div>
      {rows.length>0 && <>
        <div className="matrix-scroll"><table><thead><tr><th><input type="checkbox" aria-label="انتخاب همه" checked={selected.length===rows.length}
          onChange={e=>setRows(rows.map(row=>({...row,selected:e.target.checked})))}/></th>
          <th>ترکیب</th><th>عکس‌ها</th><th>قیمت (ریال)</th><th>SKU</th><th>موجودی کل</th></tr></thead><tbody>
          {rows.map((row,i)=><tr key={rowKey(row)}><td><input aria-label={row.title} type="checkbox" checked={row.selected} onChange={e=>patch(i,{selected:e.target.checked})}/></td>
            <th scope="row">{row.title} <small>{row.id?"ثبت‌شده":"جدید"}</small></th>
            <td><VariantRowPhotos title={row.title} files={photos[rowKey(row)] || []}
              existing={media.filter(item=>item.kind==="image" && !!row.id && item.variant_id===row.id)}
              change={files=>{setPhotos(current=>({...current,[rowKey(row)]:files}));patch(i,{selected:true});}}/></td>
            <td><input aria-label={"قیمت "+row.title} type="number" min="1" value={row.price_rial||""} onChange={e=>patch(i,{selected:true,price_rial:Number(e.target.value)})}/></td>
            <td><input aria-label={"SKU "+row.title} dir="ltr" readOnly={!!row.id} value={row.sku} onChange={e=>patch(i,{sku:e.target.value})}/></td>
            <td><input aria-label={"موجودی "+row.title} type="number" min="0" value={row.on_hand} onChange={e=>patch(i,{selected:true,on_hand:Number(e.target.value)})}/></td></tr>)}
        </tbody></table></div>
        {save && <button type="button" disabled={!selected.length} onClick={()=>void submit()}>ذخیره {selected.length.toLocaleString("fa-IR")} ردیف</button>}
      </>}
      <p role="status">{notice}</p>
    </fieldset>
  </section>
}
