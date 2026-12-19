"use client";
import {ProductSpecialization} from "./product-specialization";
import {completeAdminDraft} from "@/lib/admin-draft-events";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {useAdminStorefront} from "./admin-shell";
import {ManagedStock,managedStock,type StockMode} from "./managed-stock";
import {ProductReference,type ProductReferenceItem} from "./product-reference";

import {useNavigationGuard} from "./admin-navigation-guard";
import {EntityChangeHistory} from "./admin-change-history";

import {useAdminProductSearch} from "./admin-product-search";


import type {ProductServiceInfo} from "@/lib/types";
import {FormEvent,useCallback,useEffect,useMemo,useRef,useState} from "react";
import {Check,ChevronDown,Plus,Search,Trash2,X} from "lucide-react";
import {api} from "@/lib/api";
import {AdminMediaManager, type MediaEditorHandle} from "./admin-media-manager";
import {ProductPageHeader} from "./product-page-header";
import {photoUploadTask,type PhotoJob} from "./variant-row-photos";
import {VariantMatrix,type MatrixRow} from "./admin-variant-matrix";
import {AdminDescriptionEditor} from "./admin-description-editor";
import {AdminProductSEO, type AdminSEO} from "./admin-product-seo";
import {CatalogAmount} from "./catalog-number";
import {displayToman} from "@/lib/catalog-money";
import {decodeDescriptionBlocks} from "@/lib/product-description";

type Brand={id:string;slug:string;name:string};
type Category={id:string;slug:string;name:string;parent_id:string};
type Option={id:string;label:string;value:string;position:number};
type Attribute={id:string;code:string;name:string;data_type:"text"|"number"|"boolean"|"option";unit:string;is_filterable:boolean;is_variant_axis:boolean;position:number;options:Option[]};
type Variant=StockMode & {id:string;sku:string;title:string;barcode:string;is_active:boolean;weight_grams:number|null;price_rial:number|null;compare_at_rial:number|null;on_hand:number;reserved:number;options:Record<string,string>};
type Media={id:string;variant_id:string;option_id:string;kind:"image"|"video"|"document";url:string;alt:string;mime_type:string;position:number;is_primary:boolean};
type ProductValue={attribute_id:string;option_id?:string;text_value?:string;number_value?:number;bool_value?:boolean};
export type Product={revision?:number;kind?:"physical"|"digital"|"service";service_info?:ProductServiceInfo;id:string;slug:string;name:string;model:string;brand_id:string;primary_category_id:string;short_description:string;description:string;state:"draft"|"active"|"archived";category_ids:string[];variants:Variant[];media:Media[];attributes:ProductValue[];seo:AdminSEO};
type CoreFields=Pick<Product,"slug"|"short_description"|"description"|"state"|"category_ids">;
type RelatedItem={product_id:string;name:string;relation_type:"related"|"accessory"|"alternative"|"upsell";position:number};
function hasMeaningfulDescription(value:string){const blocks=decodeDescriptionBlocks(value);if(!blocks)return Boolean(value.trim());return blocks.some(block=>block.type==="bullets"?block.items.some(item=>item.trim()):Boolean(block.text.trim()||block.spans?.some(span=>span.text.trim())))}

const pricingModes=[
  ["quick","ویرایش سریع"],
  ["matrix","رنگ، سایز و ویرایش گروهی"],
  ["details","جزئیات و افزودن مدل"],
] as const;
type PricingMode=typeof pricingModes[number][0];

export function AdminCatalogManager({productId,onChanged,onClose,focusSection,onNewCategory}:{onNewCategory:(item:ProductReferenceItem)=>void;productId:string;focusSection?:string;onChanged:()=>void;onClose:()=>void}){
 const storefront=useAdminStorefront();
 const[product,setProduct]=useState<Product>();const[brands,setBrands]=useState<Brand[]>([]);const[categories,setCategories]=useState<Category[]>([]);const[attributes,setAttributes]=useState<Attribute[]>([]);const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);const[dirty,setDirty]=useState(false);
 const coreVersion=useRef<{id:string;value:number}|undefined>(undefined);
 const [coreDraft,setCoreDraft]=useState<CoreFields>();
 const [serviceDraft,setServiceDraft]=useState<{provider:string;months:string;installation:string;contents:string}>();
 const mediaEditor = useRef<MediaEditorHandle>(null);
 const [mediaDirty, setMediaDirty] = useState(false);
 const hasUnsavedChanges = dirty || mediaDirty;
 const [pending,setPending]=useState<Record<string,string>>({});
 const [epochs,setEpochs]=useState<Record<string,number>>({});
 const [seoBusy,setSeoBusy]=useState(false);
 const [quickId,setQuickId]=useState("");
 const [quickDrafts,setQuickDrafts]=useState<Record<string,{price:string;stock:string}>>({});
 const [pricingMode,setPricingMode]=useState<PricingMode>();
 const [creatingOption,setCreatingOption]=useState(false);
 const [matrixDirty,setMatrixDirty]=useState(false);
 const [retryPhotos,setRetryPhotos]=useState<(()=>Promise<void>) | null>(null);
 const sections={...pending,...(matrixDirty?{"variant-matrix":"جدول تنوع‌ها"}:{}),...(retryPhotos?{"retry-photos":"بارگذاری ناتمام عکس‌ها"}:{})};
 const unsaved=hasUnsavedChanges || Object.keys(sections).length>0;
 const pricingPending=Object.keys(pending).some(id=>id.startsWith("variant-")||id.startsWith("quick-"));
 useNavigationGuard(unsaved,busy||seoBusy||creatingOption);
 function mark(id:string,label:string){
   setPending(old=>old[id]===label?old:{...old,[id]:label});
 }
 function clear(id:string){
   setPending(old=>{const next={...old};delete next[id];return next});
 }
 async function refreshVariant(id:string){
   await completeAdminDraft(`variant:${productId}:${id}`);await completeAdminDraft(`variant-quick:${id}`);
   setQuickDrafts(old=>{const next={...old};delete next[id];return next});
   clear("quick-"+id);
   clear("variant-"+id);
   setEpochs(old=>({...old,[id]:(old[id]||0)+1}));
 }
 function locate(id:string){
   const target=document.getElementById(id);
   for(let node=target;node;node=node.parentElement)if(node instanceof HTMLDetailsElement)node.open=true;
   target?.scrollIntoView({block:"center"});
 }
 const [referencesReady,setReferencesReady]=useState(false);
 const [identity,setIdentity]=useState<{id:string;name:string;model:string;brandId:string}>();
 const load = useCallback(async () => {
   try {
     const item = await api<Product>(`/admin/products/${productId}`);
     if(coreVersion.current?.id!==item.id)coreVersion.current={id:item.id,value:item.revision??0};
     setProduct(item);
     setIdentity(current => current?.id === item.id ? current : { id: item.id, name: item.name, model: item.model || "", brandId: item.brand_id });
   } catch (error) {
     setMessage(error instanceof Error ? error.message : "دریافت محصول انجام نشد.");
   }
 }, [productId]);
 const loadReferences = useCallback(async () => {
   try {
     const [brands, categories, attributes] = await Promise.all([
       api<Brand[]>("/admin/brands"), api<Category[]>("/admin/categories"), api<Attribute[]>("/admin/attributes"),
     ]);
     setBrands(brands); setCategories(categories); setAttributes(attributes); setReferencesReady(true);
   } catch (error) {
     setMessage(error instanceof Error ? error.message : "دریافت اطلاعات کاتالوگ انجام نشد.");
   }
 }, []);
 useEffect(() => { void load(); void loadReferences(); }, [load, loadReferences]);
 async function run(action:()=>Promise<unknown>,success:string){setBusy(true);setMessage("");try{await action();setMessage(success);await load();onChanged();return true}catch(error){setMessage(error instanceof Error?error.message:"ذخیره اطلاعات انجام نشد.");return false}finally{setBusy(false)}}
 const [revision,setRevision]=useState(0);
 const [chosenCategory,chooseCategory]=useState("");
 useEffect(()=>chooseCategory(product?.primary_category_id||""),[product?.id,product?.primary_category_id]);
 const loadedID=product?.id;
 useEffect(()=>{if(referencesReady&&focusSection&&loadedID===productId){
   locate(focusSection);
 }},[loadedID,productId,focusSection,referencesReady]);
 if(!product || !identity || !referencesReady)return <section className="admin-editor"><div className="admin-editor-head"><h2>ویرایش محصول</h2><button type="button" onClick={onClose}>بستن</button></div><p role="status">{message||"در حال دریافت اطلاعات…"}</p>{message&&<button type="button" onClick={()=>{setMessage("");void load();void loadReferences();}}>تلاش دوباره</button>}</section>;
 const productKey=product.id;
 const core:CoreFields=coreDraft??product;
 const services=serviceDraft??{provider:product.service_info?.warranty_provider??"",months:String(product.service_info?.warranty_months??""),installation:product.service_info?.installation??"",contents:product.service_info?.box_contents??""};

 function updateCore(changes:Partial<CoreFields>){setCoreDraft(old=>({...core,...old,...changes}));setDirty(true)}

 async function saveProduct(event:FormEvent<HTMLFormElement>) {
   event.preventDefault(); if(busy)return;
   const f=new FormData(event.currentTarget); const state=String(f.get("state")||"draft");
   const category=String(f.get("primary_category_id")||""); const shortDescription=String(f.get("short_description")||"").trim(); const description=String(f.get("description")||"");
   if(dirty && state==="active") {
     const hasPrimary=mediaEditor.current?.hasPrimary() ?? product?.media.some(item=>item.kind==="image"&&item.is_primary);
     const missing=[!category&&"دسته اصلی",!shortDescription&&"معرفی کوتاه",!hasMeaningfulDescription(description)&&"توضیحات محصول",!hasPrimary&&"تصویر اصلی",!product?.variants.some(item=>item.is_active&&(item.price_rial||0)>0)&&"قیمت معتبر"].filter(Boolean);
     if(missing.length){setMessage(`انتشار انجام نشد؛ این موارد را کامل کنید: ${missing.join("، ")}.`);return;}
   }
   const saved=await run(async()=>{
     if(mediaDirty)await mediaEditor.current?.save();
     if(dirty){const saved=await api<{revision:number}>(`/admin/products/${productKey}`,{method:"PATCH",body:JSON.stringify({revision:coreVersion.current?.value??0,name:f.get("name"),slug:f.get("slug"),model:f.get("model"),brand_id:f.get("brand_id")||null,primary_category_id:category||null,state,short_description:shortDescription,description,category_ids:f.getAll("category_ids").map(String)})});coreVersion.current={id:productKey,value:saved?.revision??(coreVersion.current?.value??0)+1};}
   },"تغییرات محصول ذخیره شد.");
   if(saved){setDirty(false);setCoreDraft(undefined)}
 }
 async function saveProductAttributes(values:ProductValue[]){if(await run(()=>api(`/admin/products/${productKey}/attributes`,{method:"PUT",body:JSON.stringify({attributes:values})}),"ویژگی‌های محصول ذخیره شد."))clear("admin-product-features")}
 async function saveVariant(value:VariantInput,id?:string){if(await run(()=>api(id?`/admin/variants/${id}`:`/admin/products/${productKey}/variants`,{method:id?"PATCH":"POST",body:JSON.stringify(value)}),id?"تنوع به‌روزرسانی شد.":"تنوع جدید ایجاد شد.")){setPricingMode("details");refreshVariant(id||"new")}}
 async function saveMatrix(rows:MatrixRow[],photos:PhotoJob[]){
   const saved=!rows.length || await run(()=>api(`/admin/products/${productKey}/variants/matrix`,{method:"POST",body:JSON.stringify({rows})}),"تنوع‌ها ذخیره شدند.");
   if(saved && rows.length)product?.variants.forEach(item=>refreshVariant(item.id));
   if(!saved || !photos.length)return saved;
   const upload=photoUploadTask(productKey,photos);
   async function finish(){
     setBusy(true);
     try{
       await upload();await load();setRetryPhotos(null);setMessage("قیمت، موجودی و عکس‌های تنوع‌ها ذخیره شدند.");
     }catch(error){
       setMessage(`تنوع‌ها ذخیره شدند. ${error instanceof Error?error.message:"بارگذاری عکس‌ها کامل نشد."}`);
       setRetryPhotos(()=>finish);
     }finally{setBusy(false);}
   }
   await finish();
   return true;
 }
 async function stopSales(){
   if(!product || busy || !window.confirm(`فروش همهٔ تنوع‌های «${product.name}» متوقف شود؟ محصول با برچسب ناموجود نمایش داده می‌شود و تعداد انبار حفظ می‌شود.`))return;
   if(await run(()=>api(`/admin/products/${product.id}/stop-sales`,{method:"POST"}),"فروش متوقف شد. برای شروع دوباره، تنوع موردنظر را فعال کنید."))product.variants.forEach(item=>refreshVariant(item.id));
 }
 function closeEditor(){if(busy||seoBusy||creatingOption)return;if(unsaved&&!window.confirm("تغییرات محصول ذخیره نشده است. بدون ذخیره خارج می‌شوید؟"))return;onClose()}
 function discardIdentity(){
   if(!product || !window.confirm("تغییرات اطلاعات محصول کنار گذاشته شود؟"))return;
   coreVersion.current=undefined;setIdentity(undefined);
   mediaEditor.current?.discard();setCoreDraft(undefined);chooseCategory(product.primary_category_id||"");
   setRevision(n=>n+1);setDirty(false);setMessage("");void load();
 }
 const quickVariant=product.variants.find(item=>item.id===quickId)??product.variants[0];
 const quickDraft=quickVariant?(quickDrafts[quickVariant.id]??{price:quickVariant.price_rial==null?"":displayToman(quickVariant.price_rial),stock:String(quickVariant.on_hand)}):undefined;
 const mode=pricingMode??(focusSection==="variant-matrix"?"matrix":product.variants.length?"quick":"details");
 const pricingLocked=matrixDirty||pricingPending;
 return <section className="product-workbench" aria-busy={busy}>
  <AdminDraftRecovery id={`product-core:${productKey}`} label="مشخصات محصول" value={{core,identity,category:chosenCategory}} baseline={{slug:product.slug,name:product.name,model:product.model,brand_id:product.brand_id,primary_category_id:product.primary_category_id,short_description:product.short_description,description:product.description,state:product.state,category_ids:product.category_ids}} dirty={dirty} busy={busy} restore={v=>{setCoreDraft(v.core);setIdentity(v.identity);chooseCategory(v.category);setDirty(true);setRevision(n=>n+1)}}/>

  <ProductPageHeader title={product.name} state={product.state} form="admin-product-info" dirty={hasUnsavedChanges} saveHint="این دکمه مشخصات و تصاویر عمومی را ذخیره می‌کند. قیمت، موجودی و سایر بخش‌ها دکمهٔ ذخیرهٔ خودشان را دارند." busy={busy||seoBusy||creatingOption} back={closeEditor} discard={discardIdentity}/>
  {Object.keys(sections).length>0 && <div className="product-pending" role="status">
    <span>این بخش‌ها را جداگانه ذخیره کنید</span>
    {Object.entries(sections).map(([id,label])=><button key={id} type="button" onClick={()=>locate(id)}>{label}</button>)}
  </div>}
  {message && <p className="product-notice" role="status">{message}</p>}
  <div className="product-columns">
    <div className="product-main-column">
      <form key={productKey+revision} id="admin-product-info" className="product-panel" onSubmit={saveProduct} onChange={()=>setDirty(true)}>
        <label>نام محصول<input name="name" value={identity.name} onChange={e=>setIdentity({...identity,name:e.target.value})} required/></label>
        <label className="wide">معرفی کوتاه<small>یک جمله روشن درباره کاربرد و مزیت اصلی محصول</small><input name="short_description" value={core.short_description} onChange={e=>updateCore({short_description:e.target.value})}/></label><div className="reference-field wide">
          <label className="wide">دسته اصلی<select name="primary_category_id" onChange={e=>chooseCategory(e.target.value)} value={chosenCategory}><option value="">انتخاب دسته اصلی</option>{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <ProductReference kind="category" items={categories} disabled={busy} onSelect={(id,created)=>{
            if(created){setCategories(old=>[...old,created]);onNewCategory(created);}
            chooseCategory(id);setDirty(true);
          }}/>
        </div>
        <details><summary>دسته‌های تکمیلی</summary><CategoryPicker categories={categories} initial={core.category_ids} changed={ids=>updateCore({category_ids:ids})}/></details>
      </form>
  <ProductSpecialization key={productKey} id={productKey} state={product.state} changed={load}/><section id="admin-product-variants" className="product-panel product-pricing-editor">
    <h2>{product.kind==="digital"?"قیمت و مجوز فروش":product.kind==="service"?"قیمت و ظرفیت خدمت":"قیمت و موجودی"}</h2>
    {product.variants.length>1 && <small>
      {product.variants.length.toLocaleString("fa-IR")} مدل · {product.variants.filter(item=>item.is_active).length.toLocaleString("fa-IR")} فعال · {product.variants.filter(item=>(item.price_rial||0)>0).length.toLocaleString("fa-IR")} قیمت‌دار · مجموع موجودی قابل فروش {product.variants.reduce((total,item)=>total+Math.max(0,item.on_hand-item.reserved),0).toLocaleString("fa-IR")}
    </small>}
    <div role="group" aria-label="روش ویرایش قیمت و موجودی" className="pricing-modes">
      {pricingModes.map(([key,label])=>key==="quick"&&!product.variants.length?null:
        <button key={key} type="button" aria-pressed={mode===key}
          disabled={busy||creatingOption||(mode!==key&&pricingLocked)}
          onClick={()=>setPricingMode(key)}>{label}</button>)}
    </div>
    {pricingLocked && <p role="status">پیش از تغییر مدل یا روش ویرایش، تغییرات این بخش را ذخیره یا لغو کنید.</p>}
    {mode==="quick" && (
      <div className="product-quick-stock">
        {product.variants.length>1 && <label>انتخاب مدل
          <select value={quickVariant.id} disabled={busy||pricingLocked} onChange={event=>setQuickId(event.target.value)}>
            {product.variants.map(item=><option key={item.id} value={item.id}>
              {[item.title,item.sku].filter(Boolean).join(" — ")}{item.is_active?"":" (غیرفعال)"}
            </option>)}
          </select>
        </label>}
        {quickVariant && <form id={"quick-"+quickVariant.id} key={quickVariant.id+":"+(epochs[quickVariant.id]||0)} inert={busy||matrixDirty||!!pending["variant-"+quickVariant.id]}
          onChange={()=>mark("quick-"+quickVariant.id,"قیمت و موجودی "+(quickVariant.title||quickVariant.sku))} onSubmit={event=>{
            event.preventDefault();
            const fields=new FormData(event.currentTarget);
            const price=String(fields.get("price_rial") || "");
            const changes: {price_rial?:number;on_hand?:number;previous_stock?:number}={};
            if(price!=="" && Number(price)!==quickVariant.price_rial)changes.price_rial=Number(price);
            const stock=Number(fields.get("on_hand"));
            if(!managedStock(quickVariant)&&stock!==quickVariant.on_hand){
              changes.on_hand=stock;
              changes.previous_stock=quickVariant.on_hand;
            }
            if(!Object.keys(changes).length){refreshVariant(quickVariant.id);setMessage("قیمت و موجودی تغییری نکرده‌اند.");return}
            void run(()=>api(`/admin/variants/${quickVariant.id}/quick`,{method:"PATCH",body:JSON.stringify(changes)}),"قیمت و موجودی ذخیره شد.").then(ok=>{if(ok)refreshVariant(quickVariant.id)});
          }}><AdminDraftRecovery id={`variant-quick:${quickVariant.id}`} label="قیمت و موجودی مدل" value={quickDraft!} baseline={{price:quickVariant.price_rial,stock:quickVariant.on_hand}} dirty={!!pending["quick-"+quickVariant.id]} busy={busy} restore={v=>{setQuickDrafts(old=>({...old,[quickVariant.id]:v}));mark("quick-"+quickVariant.id,"قیمت و موجودی")}}/>
          <label>قیمت فروش<CatalogAmount label="قیمت فروش" name="price_rial" required={quickVariant.price_rial!=null} textValue={quickDraft?.price} onTextChange={price=>setQuickDrafts(old=>({...old,[quickVariant.id]:{...quickDraft!,price}}))}/></label>
          {managedStock(quickVariant)?<ManagedStock item={quickVariant}/>:<label>تعداد موجود<input name="on_hand" type="number" min={quickVariant.reserved} value={quickDraft?.stock??""} onChange={e=>setQuickDrafts(old=>({...old,[quickVariant.id]:{...quickDraft!,stock:e.target.value}}))} required/></label>}
          <div className="quick-actions">
            <button type="submit" disabled={busy||!pricingPending}>{managedStock(quickVariant)?"ذخیره قیمت":"ذخیره قیمت و موجودی"}</button>
            {pending["quick-"+quickVariant.id] && <button type="button" className="secondary" disabled={busy} onClick={()=>refreshVariant(quickVariant.id)}>لغو ویرایش</button>}
          </div>
        </form>}
      </div>
    )}
    {mode==="details" && <div>
      <p>کد کالا، بارکد، وزن و قیمت قبل از تخفیف را برای هر مدل تنظیم کنید.</p>
      {pricingPending && <button className="secondary" type="button" disabled={busy} onClick={()=>{
        if(!window.confirm("ویرایش‌های ذخیره‌نشدهٔ همهٔ مدل‌ها کنار گذاشته شود؟"))return;
        for(const key of Object.keys(pending))if(key.startsWith("variant-"))refreshVariant(key.slice(8));
      }}>لغو ویرایش مدل‌ها</button>}
      <div className="admin-variant-list">{product.variants.map((item,index)=><VariantForm recoveryId={productKey+":"+item.id} key={item.id+":"+(epochs[item.id]||0)} mark={()=>mark("variant-"+item.id,"تنوع "+(item.title||item.sku))} index={index} value={item} attributes={attributes.filter(attribute=>attribute.is_variant_axis)} disabled={busy||matrixDirty||!!pending["quick-"+item.id]} save={value=>saveVariant(value,item.id)}/>)}</div><details className="admin-add-variant" open={!product.variants.length}><summary><Plus/> افزودن تنوع جدید</summary><VariantForm recoveryId={productKey+":new"} key={epochs.new||0} mark={()=>mark("variant-new","تنوع جدید")} index={product.variants.length} attributes={attributes.filter(attribute=>attribute.is_variant_axis)} disabled={busy||matrixDirty} save={value=>saveVariant(value)}/></details>
    </div>}
    <div className="pricing-table" hidden={mode!=="matrix"}>
  <VariantMatrix recoveryId={productKey} onCreating={setCreatingOption} onPending={setMatrixDirty} key={`${productKey}:variants`} axes={attributes.filter(a=>a.is_variant_axis)} variants={product.variants} prefix={product.slug} busy={busy || pricingPending || !!retryPhotos} media={product.media} save={saveMatrix}/>
    </div>
  </section>
  <AdminMediaManager key={`${productKey}:media`} editorRef={mediaEditor} disabled={busy} onDirtyChange={setMediaDirty} productId={productKey} items={product.media} variants={product.variants} attributes={attributes.filter(attribute=>attribute.is_variant_axis)}/>
      <section className="product-panel">
        <AdminDescriptionEditor key={productKey+revision} form="admin-product-info" initial={core.description} onChange={description=>updateCore({description})}/>
      </section>
  {retryPhotos && <button id="retry-photos" type="button" disabled={busy} onClick={()=>void retryPhotos()}>ادامهٔ بارگذاری عکس‌های تنوع</button>}
  <ProductAttributes productId={productKey} dirty={!!pending["admin-product-features"]} mark={()=>mark("admin-product-features","ویژگی‌ها")} category={chosenCategory} attributes={attributes.filter(item=>!item.is_variant_axis)} values={product.attributes} disabled={busy} save={saveProductAttributes}/>
  <form key={productKey+"-service"} id="service-info" inert={busy} onChange={()=>mark("service-info","گارانتی و نصب")} className="admin-editor-grid" onSubmit={event=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    void run(()=>api(`/admin/products/${productKey}/service-info`,{method:"PUT",body:JSON.stringify({
      warranty_provider:data.get("provider"),warranty_months:data.get("months")?Number(data.get("months")):null,
      installation:data.get("installation"),box_contents:data.get("contents"),
    })}),"اطلاعات گارانتی و نصب ذخیره شد.").then(ok=>{if(ok){clear("service-info");setServiceDraft(undefined)}});
  }}>
    <AdminDraftRecovery id={`product-service:${productKey}`} label="گارانتی و نصب" value={services} baseline={product.service_info} dirty={!!pending["service-info"]} busy={busy} restore={v=>{setServiceDraft(v);mark("service-info","گارانتی و نصب")}}/><div className="admin-form-section-heading wide"><h3>گارانتی، نصب و اقلام همراه</h3></div>
    <label>شرکت گارانتی<input name="provider" maxLength={160} value={services.provider} onChange={e=>setServiceDraft({...services,provider:e.target.value})}/></label>
    <label>مدت گارانتی (ماه)<input name="months" type="number" min={0} max={600} value={services.months} onChange={e=>setServiceDraft({...services,months:e.target.value})}/></label>
    <label>شرایط نصب<textarea name="installation" maxLength={2000} value={services.installation} onChange={e=>setServiceDraft({...services,installation:e.target.value})}/></label>
    <label>اقلام داخل جعبه<textarea name="contents" maxLength={2000} value={services.contents} onChange={e=>setServiceDraft({...services,contents:e.target.value})}/></label>
    <button disabled={busy}>ذخیره اطلاعات خدمات محصول</button>
  </form>
  <AdminProductSEO key={`${productKey}:seo`} productId={productKey} productName={product.name} shortDescription={product.short_description} slug={product.slug} seo={product.seo} refresh={load} onEdit={()=>mark("admin-product-seo","سئو")} onSaved={()=>clear("admin-product-seo")} onBusy={setSeoBusy}/>
  <RelatedProductsManager productId={productKey}/>
  <AttributeManager attributes={attributes} disabled={busy} refresh={loadReferences}/>
    </div>
    <aside key={productKey} className="product-side-column" onChange={()=>setDirty(true)}>
      <section key={"state"+revision} className="product-panel"><h2>وضعیت</h2><label><select aria-label="وضعیت انتشار" form="admin-product-info" name="state" value={core.state} onChange={e=>updateCore({state:e.target.value as Product["state"]})}><option value="draft">پیش‌نویس</option><option value="active">فعال و قابل نمایش</option><option value="archived">بایگانی</option></select></label></section>
      <section className="product-panel"><h2>سازمان‌دهی محصول</h2><div className="reference-field">
          <label>برند<select form="admin-product-info" name="brand_id" value={identity.brandId||""} onChange={e=>setIdentity({...identity,brandId:e.target.value})}><option value="">بدون برند</option>{brands.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <ProductReference kind="brand" items={brands} disabled={busy} onSelect={(id,created)=>{
            if(created){setBrands(old=>[...old,created]);}
            setIdentity(old=>old?{...old,brandId:id}:old);setDirty(true);
          }}/>
        </div><label>مدل<input form="admin-product-info" name="model" dir="ltr" value={identity.model} onChange={e=>setIdentity({...identity,model:e.target.value})}/></label></section>
      <details key={"slug"+revision} className="product-panel"><summary>نشانی صفحه</summary><label>نشانی انگلیسی<input form="admin-product-info" name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={core.slug} onChange={e=>updateCore({slug:e.target.value})} required/></label></details>
      {product.state==="active" && <section className="product-panel">{storefront&&<a href={new URL("/product/"+encodeURIComponent(product.slug),storefront).href} target="_blank" rel="noopener noreferrer">مشاهده در فروشگاه ↗</a>}<button type="button" disabled={busy || matrixDirty || pricingPending || !product.variants.some(item=>item.is_active)} onClick={stopSales}>ناموجود کردن محصول</button></section>}
      <EntityChangeHistory kind="product" id={productKey} revision={busy ? "saving" : "ready"}/>
    </aside>
  </div>
 </section>
}

function CategoryPicker({categories,initial,changed}:{categories:Category[];initial:string[];changed:(ids:string[])=>void}){
 const selected=initial;const setSelected=(change:(ids:string[])=>string[])=>changed(change(selected));const[query,setQuery]=useState("");
 const available=categories.filter(item=>!selected.includes(item.id)&&item.name.includes(query.trim())).slice(0,10);
 return <div className="admin-category-picker wide"><div className="admin-picker-heading"><div><b>دسته‌های تکمیلی</b><small>برای نمایش محصول در مسیرهای دیگر فروشگاه</small></div><span>{selected.length.toLocaleString("fa-IR")} انتخاب</span></div>{selected.map(id=><input key={id} type="hidden" name="category_ids" value={id}/>)}<div className="admin-category-chips">{selected.length?selected.map(id=>{const item=categories.find(category=>category.id===id);return item&&<button key={id} type="button" onClick={()=>setSelected(values=>values.filter(value=>value!==id))}>{item.name}<X/></button>}):<p>دسته تکمیلی انتخاب نشده است.</p>}</div><details><summary><Plus/> افزودن دسته</summary><label className="admin-picker-search"><Search/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="نام دسته را جست‌وجو کنید…"/></label><div className="admin-picker-options">{available.map(item=><button key={item.id} type="button" onClick={()=>{setSelected(values=>[...values,item.id]);setQuery("")}}><span>{item.name}</span><Plus/></button>)}{!available.length&&<small>دسته دیگری پیدا نشد.</small>}</div></details></div>
}

function ProductAttributes({productId,dirty,mark,category,attributes,values,disabled,save}:{productId:string;dirty:boolean;mark:()=>void;category:string;attributes:Attribute[];values:ProductValue[];disabled:boolean;save:(values:ProductValue[])=>void}){
 const initial=useMemo(()=>Object.fromEntries(values.map(value=>[value.attribute_id,value])),[values]);const[current,setCurrent]=useState<Record<string,ProductValue>>(initial);const[visible,setVisible]=useState(()=>values.map(value=>value.attribute_id));const[query,setQuery]=useState("");const[showMore,setShowMore]=useState(false);useEffect(()=>{if(dirty)return;setCurrent(initial);setVisible(values.map(value=>value.attribute_id))},[dirty,initial,values]);
 function update(attribute:Attribute,raw:string|boolean){mark();if(raw===""){setCurrent(value=>{const next={...value};delete next[attribute.id];return next});return}let value:ProductValue={attribute_id:attribute.id};if(attribute.data_type==="option")value.option_id=String(raw);else if(attribute.data_type==="number")value.number_value=Number(raw);else if(attribute.data_type==="boolean")value.bool_value=raw===true||raw==="true";else value.text_value=String(raw);setCurrent(items=>({...items,[attribute.id]:value}))}
 const [assigned,setAssigned]=useState<{attribute_id:string;required:boolean;selected:boolean}[]>([]);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
   setAssigned([]);setFailed(false);
   if(!category)return;
   const controller=new AbortController();
   api<typeof assigned>(`/admin/categories/${category}/attributes`,{signal:controller.signal})
    .then(rows=>{if(!controller.signal.aborted)setAssigned(rows.filter(row=>row.selected))})
    .catch(()=>{if(!controller.signal.aborted)setFailed(true)});
   return ()=>controller.abort();
 },[category]);
 const ids=[...new Set([...assigned.map(row=>row.attribute_id),...visible])];
 const required=new Set(assigned.filter(row=>row.required).map(row=>row.attribute_id));
 const shown=ids.map(id=>attributes.find(item=>item.id===id)).filter((item):item is Attribute=>Boolean(item));const unused=attributes.filter(item=>!ids.includes(item.id)).sort((a,b)=>Number(b.is_filterable)-Number(a.is_filterable)||a.position-b.position||a.name.localeCompare(b.name,"fa"));const suggestions=(query.trim()?unused.filter(item=>item.name.includes(query.trim())):unused).slice(0,query.trim()?12:showMore?24:8);function add(attribute:Attribute){setVisible(items=>[...items,attribute.id]);setQuery("")}
 return <div id="admin-product-features" className="admin-subsection admin-guided-attributes"><AdminDraftRecovery id={`product-fields:${productId}`} label="مشخصات فنی" value={{current,visible}} baseline={values} dirty={dirty} busy={disabled} restore={v=>{setCurrent(v.current);setVisible(v.visible);mark()}}/><div className="admin-section-title"><div><p>مشخصات فنی</p><h3>ویژگی‌های محصول</h3><small>فقط ویژگی‌هایی را اضافه کنید که برای مقایسه و تصمیم خرید واقعاً مفیدند.</small></div><span>{shown.length.toLocaleString("fa-IR")} ویژگی</span></div>{failed&&<p role="alert">فهرست مشخصات دسته دریافت نشد.</p>}{assigned.length>0&&<p>ابتدا مشخصات الزامی را ذخیره کنید و سپس محصول را منتشر کنید.</p>}{shown.length?<div className="admin-attribute-grid">{shown.map(attribute=><label key={attribute.id}><span><b>{attribute.name}{attribute.unit&&` (${attribute.unit})`}{required.has(attribute.id)&&" • الزامی برای انتشار"}</b><button type="button" title="حذف این ویژگی از محصول" onClick={()=>{setVisible(items=>items.filter(id=>id!==attribute.id));update(attribute,"")}}><Trash2/><small>{assigned.some(row=>row.attribute_id===attribute.id)?"پاک کردن مقدار":"حذف"}</small></button></span>{attribute.data_type==="option"?<select value={current[attribute.id]?.option_id||""} onChange={event=>update(attribute,event.target.value)}><option value="">انتخاب مقدار</option>{attribute.options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select>:attribute.data_type==="boolean"?<select value={current[attribute.id]?.bool_value===undefined?"":String(current[attribute.id].bool_value)} onChange={event=>update(attribute,event.target.value)}><option value="">انتخاب مقدار</option><option value="true">بله</option><option value="false">خیر</option></select>:<input type={attribute.data_type==="number"?"number":"text"} value={attribute.data_type==="number"?current[attribute.id]?.number_value??"":current[attribute.id]?.text_value??""} onChange={event=>update(attribute,event.target.value)} placeholder="مقدار را وارد کنید"/>}</label>)}</div>:<div className="admin-attributes-empty"><Check/><b>هنوز ویژگی‌ای انتخاب نشده</b><p>از پیشنهادهای آماده زیر شروع کنید یا نام ویژگی را بنویسید.</p></div>}<div className="admin-attribute-discovery"><div className="admin-discovery-heading"><div><b>{query?"نتیجه جست‌وجو":"ویژگی‌های پیشنهادی"}</b><small>{query?"برای افزودن روی ویژگی کلیک کنید.":"بدون نیاز به جست‌وجو، موارد لازم را انتخاب کنید."}</small></div>{!query&&unused.length>8&&<button type="button" onClick={()=>setShowMore(value=>!value)}>{showMore?"نمایش کمتر":"ویژگی‌های بیشتر"}<ChevronDown/></button>}</div><div className="admin-suggested-attributes">{suggestions.map(attribute=><button key={attribute.id} type="button" onClick={()=>add(attribute)}><Plus/><span>{attribute.name}</span>{attribute.unit&&<small>{attribute.unit}</small>}</button>)}{!suggestions.length&&<p>ویژگی دیگری پیدا نشد.</p>}</div><label className="admin-attribute-search"><Search/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="ویژگی دیگری می‌خواهید؟ نام آن را جست‌وجو کنید…"/>{query&&<button type="button" onClick={()=>setQuery("")} aria-label="پاک کردن جست‌وجو"><X/></button>}</label></div><div className="admin-feature-actions"><small>ویژگی‌های بدون مقدار در فروشگاه نمایش داده نمی‌شوند.</small><button type="button" disabled={disabled} onClick={()=>save(Object.values(current))}>ذخیره ویژگی‌ها</button></div></div>
}

type VariantInput={previous_stock?:number;keep_stock?:boolean;sku:string;title:string;barcode:string;is_active:boolean;weight_grams:number|null;price_rial:number;compare_at_rial:number|null;on_hand:number;option_ids:string[]};
function VariantForm({recoveryId,mark,value,index,attributes,disabled,save}:{recoveryId:string;mark:()=>void;value?:Variant;index:number;attributes:Attribute[];disabled:boolean;save:(value:VariantInput)=>void}){const[active,setActive]=useState(value?.is_active??true);const[options,setOptions]=useState<Record<string,string>>(value?.options||{});const[priceMessage,setPriceMessage]=useState("");const[edited,setEdited]=useState(false);const[raw,setRaw]=useState({title:value?.title??"",sku:value?.sku??"",barcode:value?.barcode??"",weight:String(value?.weight_grams??""),stock:String(value?.on_hand??0)});const[priceText,setPriceText]=useState(value?.price_rial==null?"":displayToman(value.price_rial));const[compareText,setCompareText]=useState(value?.compare_at_rial==null?"":displayToman(value.compare_at_rial));function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const f=new FormData(event.currentTarget);const price=Number(f.get("price_rial")||0);const compareAt=Number(f.get("compare_at_rial")||0);if(price<=0){setPriceMessage("قیمت فروش باید بیشتر از صفر باشد.");return}if(compareAt>0&&compareAt<=price){setPriceMessage("قیمت قبل از تخفیف باید بیشتر از قیمت فروش باشد.");return}setPriceMessage("");save({sku:String(f.get("sku")||""),title:String(f.get("title")||""),barcode:String(f.get("barcode")||""),is_active:active,weight_grams:f.get("weight_grams")?Number(f.get("weight_grams")):null,price_rial:price,compare_at_rial:compareAt||null,on_hand:Number(f.get("on_hand")??value?.on_hand??0),previous_stock:value?.on_hand,keep_stock:!!value&&(managedStock(value)||Number(f.get("on_hand"))===value.on_hand),option_ids:Object.values(options).filter(Boolean)})}return <details className="admin-variant-card" open={!value}><summary><span className="admin-variant-index">{(index+1).toLocaleString("fa-IR")}</span><div><b>{value?.title||"تنوع جدید"}</b><small dir="ltr">{value?.sku||"SKU هنوز ثبت نشده"}</small></div><span className="admin-variant-price">{value?.price_rial?`${displayToman(value.price_rial)} تومان`:"بدون قیمت"}</span><span className="admin-variant-stock" data-empty={!value?.on_hand}>{value?`${Math.max(0,value.on_hand-value.reserved).toLocaleString("fa-IR")} موجود`:"جدید"}</span><em data-active={active}>{active?"فعال":"غیرفعال"}</em><ChevronDown/></summary><AdminDraftRecovery id={`variant:${recoveryId}`} label="جزئیات مدل" value={{raw,priceText,compareText,active,options}} baseline={value??null} dirty={edited} busy={disabled} restore={v=>{setRaw(v.raw);setPriceText(v.priceText);setCompareText(v.compareText);setActive(v.active);setOptions(v.options);setEdited(true);mark()}}/><form id={"variant-"+(value?.id||"new")} inert={disabled} onChange={()=>{setEdited(true);mark()}} className="admin-variant" onSubmit={submit}><div className="admin-variant-group"><header><span>۱</span><div><b>شناسه تنوع</b><small>عنوان، SKU و بارکد این مدل</small></div></header><div><label>عنوان<input name="title" value={raw.title} onChange={e=>setRaw(v=>({...v,title:e.target.value}))} required/></label><label>SKU<input name="sku" dir="ltr" value={raw.sku} onChange={e=>setRaw(v=>({...v,sku:e.target.value}))} required/></label><label>بارکد <small>اختیاری</small><input name="barcode" dir="ltr" value={raw.barcode} onChange={e=>setRaw(v=>({...v,barcode:e.target.value}))}/></label></div></div><div className="admin-variant-group"><header><span>۲</span><div><b>فروش و انبار</b><small>قیمت و تعداد قابل فروش</small></div></header><div><label>قیمت فروش<CatalogAmount label="قیمت فروش" name="price_rial" textValue={priceText} onTextChange={setPriceText} required/></label><label>قیمت قبل از تخفیف <small>اختیاری</small><CatalogAmount label="قیمت قبل از تخفیف" name="compare_at_rial" textValue={compareText} onTextChange={setCompareText}/></label>{value&&managedStock(value)?<ManagedStock item={value}/>:<label>موجودی<input name="on_hand" type="number" min={value?.reserved??0} value={raw.stock} onChange={e=>setRaw(v=>({...v,stock:e.target.value}))} required/></label>}<label>وزن (گرم) <small>اختیاری</small><input name="weight_grams" type="number" min="0" value={raw.weight} onChange={e=>setRaw(v=>({...v,weight:e.target.value}))}/></label></div></div>{attributes.length>0&&<div className="admin-variant-group"><header><span>۳</span><div><b>گزینه‌های این تنوع</b><small>فقط محورهای لازم مانند رنگ یا ظرفیت</small></div></header><div>{attributes.map(attribute=><label key={attribute.id}>{attribute.name}<select value={options[attribute.id]||""} onChange={event=>setOptions(items=>({...items,[attribute.id]:event.target.value}))}><option value="">انتخاب نشده</option>{attribute.options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select></label>)}</div></div>}{priceMessage&&<p className="admin-variant-error" role="alert">{priceMessage}</p>}<footer><label className="admin-check"><input type="checkbox" checked={active} onChange={event=>setActive(event.target.checked)}/>این تنوع فعال و قابل فروش باشد</label>{value&&<small>رزروشده: {value.reserved.toLocaleString("fa-IR")}</small>}<button disabled={disabled}>{value?"ذخیره تغییرات تنوع":"ایجاد تنوع"}</button></footer></form></details>}

function RelatedProductsManager({productId}:{productId:string}){
 const[items,setItems]=useState<RelatedItem[]>([]),[query,setQuery]=useState(""),[selected,setSelected]=useState(""),[relationType,setRelationType]=useState<RelatedItem["relation_type"]>("related"),[message,setMessage]=useState("");
 const {products:matches,status}=useAdminProductSearch(query);
 const products=matches.filter(item=>item.product_id!==productId);
 useEffect(()=>{void api<RelatedItem[]>(`/admin/products/${productId}/related`).then(setItems).catch(error=>setMessage(error instanceof Error?error.message:"دریافت پیشنهادها انجام نشد."))},[productId]);
 function add(){const product=products.find(item=>item.product_id===selected);if(!product||items.some(item=>item.product_id===selected&&item.relation_type===relationType))return;setItems(current=>[...current,{product_id:product.product_id,name:product.name,relation_type:relationType,position:current.length}]);setSelected("")}
 async function save(){try{await api(`/admin/products/${productId}/related`,{method:"PUT",body:JSON.stringify({items})});setMessage("پیشنهادهای مرتبط ذخیره شدند.")}catch(error){setMessage(error instanceof Error?error.message:"ذخیره پیشنهادها انجام نشد.")}}
 return <div id="admin-product-related" className="admin-subsection"><div className="admin-section-title"><div><p>کشف محصول</p><h3>پیشنهادهای مرتبط</h3></div><span>{items.length.toLocaleString("fa-IR")} محصول</span></div><p role="status">{message}</p><div className="admin-related-add"><label>جست‌وجوی محصول<input value={query} onChange={event=>{setQuery(event.target.value);setSelected("")}} placeholder="نام، مدل، SKU یا بارکد"/></label><small role="status">{status}</small><select value={selected} onChange={event=>setSelected(event.target.value)}><option value="">انتخاب محصول</option>{products.map(item=><option key={item.product_id} value={item.product_id}>{item.name}</option>)}</select><select value={relationType} onChange={event=>setRelationType(event.target.value as RelatedItem["relation_type"])}><option value="related">مرتبط</option><option value="accessory">لوازم جانبی</option><option value="alternative">جایگزین</option><option value="upsell">پیشنهاد بهتر</option></select><button type="button" onClick={add} disabled={!selected}>افزودن</button></div><div className="admin-related-list">{items.map((item,index)=><article key={`${item.product_id}-${item.relation_type}`}><span><b>{item.name}</b><small>{item.relation_type==="accessory"?"لوازم جانبی":item.relation_type==="alternative"?"جایگزین":item.relation_type==="upsell"?"پیشنهاد بهتر":"مرتبط"}</small></span><button type="button" onClick={()=>setItems(current=>current.filter((_,itemIndex)=>itemIndex!==index))}>حذف</button></article>)}</div><button type="button" onClick={()=>void save()}>ذخیره پیشنهادها</button></div>
}

function AttributeManager({attributes,disabled,refresh}:{attributes:Attribute[];disabled:boolean;refresh:()=>Promise<void>}){const[message,setMessage]=useState("");async function createAttribute(event:FormEvent<HTMLFormElement>){event.preventDefault();const f=new FormData(event.currentTarget);try{await api("/admin/attributes",{method:"POST",body:JSON.stringify({code:f.get("code"),name:f.get("name"),data_type:f.get("data_type"),unit:f.get("unit"),is_filterable:f.get("is_filterable")==="on",is_variant_axis:f.get("is_variant_axis")==="on",position:Number(f.get("position")||0)})});event.currentTarget.reset();setMessage("ویژگی ایجاد شد.");await refresh()}catch(error){setMessage(error instanceof Error?error.message:"ایجاد ویژگی انجام نشد.")}}async function createOption(event:FormEvent<HTMLFormElement>){event.preventDefault();const f=new FormData(event.currentTarget);try{await api(`/admin/attributes/${f.get("attribute_id")}/options`,{method:"POST",body:JSON.stringify({label:f.get("label"),value:f.get("value"),position:Number(f.get("position")||0)})});event.currentTarget.reset();setMessage("گزینه ویژگی ایجاد شد.");await refresh()}catch(error){setMessage(error instanceof Error?error.message:"ایجاد گزینه انجام نشد.")}}return <details className="admin-subsection"><summary>تعریف ویژگی‌ها و گزینه‌ها</summary><p role="status">{message}</p><div className="admin-create-grid"><form className="address-form" onSubmit={createAttribute}><h3>ویژگی جدید</h3><input name="name" placeholder="نام ویژگی" required/><input name="code" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="attribute-code" required/><select name="data_type" defaultValue="text"><option value="text">متن</option><option value="number">عدد</option><option value="boolean">بله/خیر</option><option value="option">گزینه‌ای</option></select><input name="unit" placeholder="واحد"/><input name="position" type="number" min="0" defaultValue="0"/><label className="admin-check"><input name="is_filterable" type="checkbox"/>قابل فیلتر</label><label className="admin-check"><input name="is_variant_axis" type="checkbox"/>محور تنوع</label><button disabled={disabled}>ایجاد ویژگی</button></form><form className="address-form" onSubmit={createOption}><h3>گزینه جدید</h3><select name="attribute_id" required defaultValue=""><option value="" disabled>ویژگی گزینه‌ای</option>{attributes.filter(item=>item.data_type==="option").map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><input name="label" placeholder="عنوان نمایشی" required/><input name="value" dir="ltr" placeholder="value" required/><input name="position" type="number" min="0" defaultValue="0"/><button disabled={disabled}>ایجاد گزینه</button></form></div></details>}
