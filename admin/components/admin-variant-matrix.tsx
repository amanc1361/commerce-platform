"use client";

import {useState} from "react";

type Option = {id:string; label:string; value:string};
type Axis = {id:string; name:string; options:Option[]};
type Variant = {id:string; sku:string; title:string; options:Record<string,string>; price_rial:number|null; on_hand:number};
type Row = {
  id:string; sku:string; title:string; option_ids:string[]; previous_price:number|null;
  previous_stock:number; price_rial:number; on_hand:number;
};
type Draft = Row & {selected:boolean};
const signature = (ids:string[]) => [...ids].sort().join(",");

export function VariantMatrix({axes,variants,prefix,busy,save}:{axes:Axis[];variants:Variant[];prefix:string;busy:boolean;save:(rows:Row[])=>Promise<boolean>}) {
  const [chosen,setChosen]=useState<string[]>([]);
  const [rows,setRows]=useState<Draft[]>([]);
  const [price,setPrice]=useState("");
  const [stock,setStock]=useState("");
  const [notice,setNotice]=useState("");
  const groups = axes.map(axis=>(axis.options??[]).filter(option=>chosen.includes(option.id))).filter(group=>group.length);
  const count = groups.length ? groups.reduce((n,group)=>n*group.length,1) : 0;
  const selected = rows.filter(row=>row.selected);

  function preview() {
    if(!count || count>200)return;
    const combinations = groups.reduce<Option[][]>((sets,group)=>sets.flatMap(set=>group.map(option=>[...set,option])),[[]]);
    const next:Draft[]=[];
    for(const options of combinations){
      const ids=options.map(option=>option.id);
      const existing=variants.filter(v=>signature(Object.values(v.options??{}))===signature(ids));
      if(existing.length>1){setNotice("چند SKU موجود دارای ترکیب یکسان هستند. ابتدا گزینه‌های آن‌ها را در فرم تنوع اصلاح کنید.");return}
      const v=existing[0];
      next.push({id:v?.id??"",sku:v?.sku??[prefix,...options.map(o=>o.value)].join("-"),title:v?.title??options.map(o=>o.label).join(" / "),
        option_ids:ids,previous_price:v?.price_rial??null,previous_stock:v?.on_hand??0,
        price_rial:v?.price_rial??0,on_hand:v?.on_hand??0,selected:!v});
    }
    setNotice("");setRows(next);
  }
  function patch(index:number,value:Partial<Draft>){
    setRows(current=>current.map((row,i)=>i===index?{...row,...value}:row));
  }
  async function submit(){
    const skus=selected.map(row=>row.sku.trim());
    if(new Set(skus).size!==skus.length || selected.some(row=>!row.sku.trim() || !Number.isSafeInteger(row.price_rial) || row.price_rial<=0 ||
      !Number.isSafeInteger(row.on_hand) || row.on_hand<0)){
      setNotice("هر ردیف انتخابی به SKU یکتا، قیمت صحیح مثبت و موجودی صحیح نامنفی نیاز دارد.");return;
    }
    const payload=selected.map(({selected:_,...row})=>row);
    if(await save(payload)){setRows([]);setNotice("ردیف‌های انتخابی ذخیره شدند.")}
    else setNotice("هیچ ردیفی ذخیره نشد. پیام خطای ویرایشگر محصول را بررسی کنید.");
  }
  return <details id="variant-matrix" className="admin-subsection variant-matrix"><summary>ماتریس تنوع‌ها · ساخت و ویرایش گروهی</summary>
    <fieldset disabled={busy}>
      {!axes.some(axis=>axis.options?.length) && <p>ابتدا یک ویژگی تنوع‌ساز و گزینه‌های آن را تعریف کنید.</p>}
      {axes.filter(axis=>axis.options?.length).map(axis=><fieldset key={axis.id}><legend>{axis.name}</legend>
        {axis.options.map(o=><label key={o.id}><input type="checkbox" checked={chosen.includes(o.id)} onChange={e=>{
          setChosen(e.target.checked?[...chosen,o.id]:chosen.filter(id=>id!==o.id));setRows([]);setNotice("");
        }}/>{o.label}</label>)}</fieldset>)}
      <button type="button" disabled={!count||count>200} onClick={preview}>پیش‌نمایش {count.toLocaleString("fa-IR")} ترکیب</button>
      {count>200 && <p>برای هر نوبت حداکثر ۲۰۰ ترکیب انتخاب کنید.</p>}
      {rows.length>0 && <>
        <div className="matrix-toolbar">
          <label>قیمت گروهی (ریال)<input type="number" min="1" value={price} onChange={e=>setPrice(e.target.value)}/></label>
          <label>موجودی گروهی<input type="number" min="0" value={stock} onChange={e=>setStock(e.target.value)}/></label>
          <button type="button" disabled={!selected.length||(!price&&!stock)} onClick={()=>setRows(rows.map(row=>row.selected?
            {...row,...(price?{price_rial:Number(price)}:{}),...(stock?{on_hand:Number(stock)}:{})}:row))}>اعمال روی انتخاب‌ها</button>
        </div>
        <div className="matrix-scroll"><table><thead><tr><th><input type="checkbox" aria-label="انتخاب همه" checked={selected.length===rows.length}
          onChange={e=>setRows(rows.map(row=>({...row,selected:e.target.checked})))}/></th>
          <th>ترکیب</th><th>SKU</th><th>قیمت (ریال)</th><th>موجودی کل</th></tr></thead><tbody>
          {rows.map((row,i)=><tr key={signature(row.option_ids)}><td><input aria-label={row.title} type="checkbox" checked={row.selected} onChange={e=>patch(i,{selected:e.target.checked})}/></td>
            <th scope="row">{row.title} <small>{row.id?"موجود":"جدید"}</small></th>
            <td><input aria-label={"SKU "+row.title} dir="ltr" readOnly={!!row.id} value={row.sku} onChange={e=>patch(i,{sku:e.target.value})}/></td>
            <td><input aria-label={"قیمت "+row.title} type="number" min="1" value={row.price_rial||""} onChange={e=>patch(i,{price_rial:Number(e.target.value)})}/></td>
            <td><input aria-label={"موجودی "+row.title} type="number" min="0" value={row.on_hand} onChange={e=>patch(i,{on_hand:Number(e.target.value)})}/></td></tr>)}
        </tbody></table></div>
        <button type="button" disabled={!selected.length} onClick={()=>void submit()}>ذخیره {selected.length.toLocaleString("fa-IR")} ردیف</button>
      </>}
      <p role="status">{notice}</p>
    </fieldset>
  </details>
}
