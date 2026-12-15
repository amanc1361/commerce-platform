"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {ManagedStock,managedStock,type StockMode} from "./managed-stock";

import {parseCatalogNumber,parseToman} from "@/lib/catalog-money";
import {api} from "@/lib/api";
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from "react";
import {VariantRowPhotos,type BoundPhoto,type PhotoJob} from "./variant-row-photos";

type Option = {id:string; label:string; value:string};
export type Axis = {id:string; name:string; options:Option[]};
type Variant = StockMode & {reserved?:number;id:string; sku:string; title:string; options:Record<string,string>; price_rial:number|null; on_hand:number};
export type MatrixRow = {
  id:string; sku:string; title:string; option_ids:string[]; previous_price:number|null;
  previous_stock:number; price_rial:number; on_hand:number;
};
type Draft = MatrixRow & {selected:boolean;priceText?:string;stockText?:string};
function toMatrixRow({selected:_,priceText:_priceText,stockText:_stockText,...row}:Draft):MatrixRow{
  return row;
}
function tomanInput(price:number){
  if(!price)return "";
  const digits=String(price).padStart(2,"0");
  return digits.slice(0,-1)+(digits.endsWith("0")?"":"."+digits.slice(-1));
}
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

export type MatrixDraft={
  commonPrice:string;commonStock:string;chosen:string[];drafts:Draft[];
  photos:Record<string,File[]>;addedAxes:Axis[];adding:boolean;axisId:string;query:string;value:string;
};

export function VariantMatrix({recoveryId,initialDraft,onDraft,axes,variants,prefix,busy,save,media=[],photoRef,onPending,onCreating,initialPrice=0}:{recoveryId?:string;initialDraft?:MatrixDraft;onDraft?:(draft:MatrixDraft)=>void;initialPrice?:number;onCreating?:(creating:boolean)=>void;onPending?:(pending:boolean)=>void;axes:Axis[];variants:Variant[];prefix:string;busy:boolean;media?:BoundPhoto[];photoRef?:Ref<{photos:()=>PhotoJob[]}>;save?:(rows:MatrixRow[],photos:PhotoJob[])=>Promise<boolean>}) {
  const [commonPrice, setCommonPrice] = useState(initialDraft?.commonPrice??"");
  const [commonStock, setCommonStock] = useState(initialDraft?.commonStock??"");
  const [chosen,setChosen]=useState<string[]>(initialDraft?.chosen??[]);
  const [drafts,setRows]=useState<Draft[]>(initialDraft?.drafts??[]);
  const [addedAxes,setAddedAxes]=useState<Axis[]>(initialDraft?.addedAxes??[]);
  const [adding,setAdding]=useState(initialDraft?.adding??false);
  const [axisId,setAxisId]=useState(initialDraft?.axisId??"");
  const [query,setQuery]=useState(initialDraft?.query??"");
  const [value,setValue]=useState(initialDraft?.value??"");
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
  const rows=[...existingRows.map(row=>{
    const draft=drafts.find(item=>item.id===row.id);
    return draft&&edited(draft)?draft:{...row,selected:draft?.selected??false};
  }),...drafts.filter(row=>!row.id)];
  const [notice,setNotice]=useState("");
  const selected = rows.filter(row=>row.selected);
  const variantsById=new Map(variants.map(item=>[item.id,item]));
  const managedSelected=selected.some(row=>managedStock(variantsById.get(row.id)));
  const stockWarning=managedSelected&&!!commonStock;
  function stockAllowed(row:Draft,stock:number){
    const variant=variantsById.get(row.id);
    return Number.isSafeInteger(stock)&&stock>=(variant?.reserved??0)&&
      (!managedStock(variant)||stock===row.previous_stock);
  }

  function applyCommonValues() {
    const price = parseToman(commonPrice);
    const stock = parseCatalogNumber(commonStock);
    if ((commonPrice && !price) || (commonStock && stock === null)) {
      setNotice("قیمت باید مثبت و حداکثر با یک رقم اعشار باشد. موجودی باید عدد صحیح صفر یا بیشتر باشد.");
      return;
    }
    if(stockWarning)return;
    if(stock!==null&&selected.some(row=>!stockAllowed(row,stock))){
      setNotice("موجودی مشترک نمی‌تواند از تعداد رزروشدهٔ یک مدل کمتر باشد.");return;
    }
    setRows(rows.map(row => row.selected ? {
      ...row, price_rial: price ?? row.price_rial, on_hand: stock ?? row.on_hand,
      priceText:price===null?row.priceText:undefined,stockText:stock===null?row.stockText:undefined,
    } : row));
    setNotice(save?"مقادیر اعمال شدند. برای ثبت نهایی ردیف‌های انتخابی را ذخیره کنید.":"مقادیر در جدول اعمال شد. برای ثبت نهایی محصول را ذخیره کنید.");
    setCommonPrice("");
    setCommonStock("");
  }

  const [photos,setPhotos]=useState<Record<string,File[]>>(initialDraft?.photos??{});
  useEffect(()=>{
    onDraft?.({commonPrice,commonStock,chosen,drafts,photos,addedAxes,adding,axisId,query,value});
  },[onDraft,commonPrice,commonStock,chosen,drafts,photos,addedAxes,adding,axisId,query,value]);
  function selectedPhotos(){
    return selected.flatMap(row=>(photos[rowKey(row)] || []).map(file=>({file,title:row.title,sku:row.sku})));
  }
  useImperativeHandle(photoRef,()=>({photos:selectedPhotos}));
  function edited(row:Draft){
    return !row.id || row.price_rial!==(row.previous_price??0) || row.on_hand!==row.previous_stock;
  }
  const commonPending=rows.length>0&&!!(commonPrice||commonStock);
  const unsaved=commonPending||rows.some(row=>edited(row)||photos[rowKey(row)]?.length);
  useEffect(()=>{onPending?.(unsaved)},[onPending,unsaved]);

  function selectValues(nextChosen:string[],source=availableAxes) {
    const groups=source.map(item=>(item.options??[]).filter(option=>nextChosen.includes(option.id))).filter(group=>group.length);
    const count=groups.reduce((total,group)=>total*group.length,1);
    if(count>200){setNotice("حداکثر ۲۰۰ ترکیب را در یک نوبت اضافه کنید.");return;}

    const combinations=groups.length ? groups.reduce<Option[][]>((sets,group)=>sets.flatMap(set=>group.map(option=>[...set,option])),[[]]) : [];
    const next=combinations.flatMap(options=>{
      const ids=options.map(option=>option.id);
      if(existingRows.some(row=>signature(row.option_ids)===signature(ids)))return [];
      return [drafts.find(row=>!row.id&&signature(row.option_ids)===signature(ids)) ?? {
        id:"",sku:[prefix,...options.map(option=>option.value)].join("-"),title:options.map(option=>option.label).join(" / "),
        option_ids:ids,previous_price:null,previous_stock:0,price_rial:initialPrice,on_hand:0,selected:true,
      }];
    });
    const removed=drafts.filter(row=>!row.id&&!next.some(item=>rowKey(item)===rowKey(row)));
    if(removed.some(row=>row.price_rial||row.on_hand||photos[rowKey(row)]?.length) &&
       !window.confirm("با تغییر ترکیب، اطلاعات و تصاویر بعضی ردیف‌های جدید حذف می‌شود. ادامه می‌دهید؟"))return;
    setChosen(nextChosen);setNotice("");
    setPhotos(old=>{const copy={...old};for(const row of removed)delete copy[rowKey(row)];return copy});
    setRows([...drafts.filter(row=>row.id),...next]);
  }
  function patch(index:number,changes:Partial<Draft>){
    const row=rows[index];
    setRows(current=>{
      const key=rowKey(row);
      const updated={...row,...changes};
      return current.some(item=>rowKey(item)===key)
        ?current.map(item=>rowKey(item)===key?updated:item)
        :[...current,updated];
    });
  }
  async function createOption(){
    const label=value.trim();
    if(!label)return;
    restoreValueFocus.current=true;
    setCreating(true);onCreating?.(true);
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
    finally{setCreating(false);onCreating?.(false);}
  }
  async function submit(){
    const changed=selected.filter(edited);
    const skus=changed.map(row=>row.sku.trim());
    if(new Set(skus).size!==skus.length || changed.some(row=>!row.sku.trim() || !Number.isSafeInteger(row.price_rial) || row.price_rial<=0 ||
      !stockAllowed(row,row.on_hand))){
      setNotice("هر ردیف انتخابی به SKU یکتا، قیمت صحیح مثبت و موجودی صحیح نامنفی نیاز دارد.");return;
    }
    const payload=changed.map(toMatrixRow);
    if(save && await save(payload,selectedPhotos())){
      const remaining=drafts.filter(row=>!row.selected&&(edited(row)||photos[rowKey(row)]?.length));
      setRows(remaining);
      if(!remaining.some(row=>!row.id))setChosen([]);
      setPhotos(old=>{const copy={...old};for(const row of selected)delete copy[rowKey(row)];return copy});
      setNotice(remaining.length?"ردیف‌های انتخابی ذخیره شدند. تغییرات ردیف‌های دیگر هنوز ذخیره نشده‌اند.":"ردیف‌های انتخابی ذخیره شدند.");
    }
    else setNotice("هیچ ردیفی ذخیره نشد. پیام خطای ویرایشگر محصول را بررسی کنید.");
  }
  const canAdd=!!value.trim()&&!!(axis||query.trim());
  const draftRows=selected.map(toMatrixRow);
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
    {recoveryId&&<AdminDraftRecovery id={`product-matrix:${recoveryId}`} label="جدول مدل‌های محصول" value={{commonPrice,commonStock,chosen,drafts,photos,addedAxes,adding,axisId,query,value}} baseline={variants} dirty={unsaved} busy={busy} restore={v=>{setCommonPrice(v.commonPrice);setCommonStock(v.commonStock);setChosen(v.chosen);setRows(v.drafts);setPhotos(v.photos);setAddedAxes(v.addedAxes);setAdding(v.adding);setAxisId(v.axisId);setQuery(v.query);setValue(v.value)}}/>}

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
        <div className="catalog-common">
          {commonPending && <input type="hidden" name="common_pending" value="true"/>}
          <label>قیمت مشترک (تومان)<input inputMode="decimal" dir="ltr" value={commonPrice} onChange={e=>setCommonPrice(e.target.value)}/></label>
          <label>موجودی هر مدل<input inputMode="numeric" dir="ltr" value={commonStock} onChange={e=>setCommonStock(e.target.value)}/></label>
          <button type="button" className="secondary" disabled={stockWarning||!selected.length || (!commonPrice && !commonStock)} onClick={applyCommonValues}>
            اعمال روی {selected.length.toLocaleString("fa-IR")} مدل
          </button>
        </div>
        {managedSelected&&<small role={stockWarning?"alert":"status"}>{stockWarning?"برای تغییر موجودی، مدل‌های وزنی و رهگیری‌شده را از انتخاب خارج کنید یا مقدار موجودی مشترک را پاک کنید.":"برای مدل‌های وزنی و رهگیری‌شده فقط قیمت مشترک قابل تغییر است."}</small>}
        {commonPending && <small role="status">مقادیر مشترک هنوز روی جدول اعمال نشده‌اند. <button type="button" onClick={()=>{setCommonPrice("");setCommonStock("");setNotice("")}}>پاک کردن مقادیر مشترک</button></small>}
        <div className="matrix-scroll"><table><thead><tr><th><input type="checkbox" aria-label="انتخاب همه" checked={selected.length===rows.length}
          onChange={e=>setRows(rows.map(row=>({...row,selected:e.target.checked})))}/></th>
          <th>ترکیب</th><th>عکس‌ها</th><th>قیمت (تومان)</th><th>SKU</th><th>موجودی کل</th></tr></thead><tbody>
          {rows.map((row,i)=><tr key={rowKey(row)}><td><input aria-label={row.title} type="checkbox" checked={row.selected} onChange={e=>patch(i,{selected:e.target.checked})}/></td>
            <th scope="row">{row.title} <small>{row.id?"ثبت‌شده":"جدید"}</small></th>
            <td data-label="عکس‌ها"><VariantRowPhotos title={row.title} files={photos[rowKey(row)] || []}
              existing={media.filter(item=>item.kind==="image" && !!row.id && item.variant_id===row.id)}
              change={files=>{setPhotos(current=>({...current,[rowKey(row)]:files}));patch(i,{selected:true});}}/></td>
            <td data-label="قیمت (تومان)"><input aria-label={"قیمت "+row.title} inputMode="decimal" dir="ltr"
              value={row.priceText??tomanInput(row.price_rial)}
              onChange={e=>patch(i,{selected:true,priceText:e.target.value,price_rial:parseToman(e.target.value)??NaN})}/>
              {row.priceText!==undefined&&!(row.price_rial>0)&&<small role="alert">قیمت مثبت به تومان با حداکثر یک رقم اعشار وارد کنید.</small>}</td>
            <td data-label="کد کالا"><input aria-label={"SKU "+row.title} dir="ltr" readOnly={!!row.id} value={row.sku} onChange={e=>patch(i,{sku:e.target.value})}/></td>
            <td data-label="موجودی کل">{managedStock(variantsById.get(row.id))
              ?<ManagedStock item={variantsById.get(row.id)!}/>
              :<><input aria-label={"موجودی "+row.title} inputMode="numeric" dir="ltr" value={row.stockText??String(row.on_hand)}
                onChange={e=>patch(i,{selected:true,stockText:e.target.value,on_hand:parseCatalogNumber(e.target.value)??NaN})}/>
                {!stockAllowed(row,row.on_hand)&&<small role="alert">تعداد را به صورت عدد صحیح و حداقل {(variantsById.get(row.id)?.reserved??0).toLocaleString("fa-IR")} وارد کنید.</small>}</>}</td></tr>)}
        </tbody></table></div>
        {save && unsaved && <button className="secondary" type="button" onClick={()=>{
          if(!window.confirm("تغییرات ذخیره‌نشده و عکس‌های جدید جدول تنوع‌ها کنار گذاشته شوند؟"))return;
          setRows([]);setChosen([]);setPhotos({});setCommonPrice("");setCommonStock("");setNotice("");
        }}>لغو تغییرات جدول</button>}
        {save && <button className="admin-primary" type="button" disabled={!selected.some(row=>edited(row)||photos[rowKey(row)]?.length)||commonPending||selected.some(row=>!stockAllowed(row,row.on_hand)||!Number.isSafeInteger(row.price_rial))} onClick={()=>void submit()}>ذخیره {selected.length.toLocaleString("fa-IR")} ردیف</button>}
      </>}
      <p role="status">{notice}</p>
    </fieldset>
  </section>
}
