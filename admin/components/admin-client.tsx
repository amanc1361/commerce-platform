"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {ManagedStock,managedStock,type StockMode} from "./managed-stock";

import {useMayLeave,useNavigationGuard} from "./admin-navigation-guard";
import { AdminSavedViews, useAdminListUrl, type AdminFilters } from "./admin-saved-views";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Boxes, CirclePlus, ImageIcon, PackageCheck, Search, SlidersHorizontal } from "lucide-react";
import { api, APIError } from "@/lib/api";
import {displayToman,editToman,parseToman} from "@/lib/catalog-money";
import { publicMediaUrl } from "@/lib/media-url";
import {CatalogIssues,CatalogAliases} from "./catalog-operations";
import { AdminBrands } from "./admin-brands";
import {LocalProductForms} from "./local-product-forms";
import type {LocalForm} from "@/lib/product-form-drafts";
import {ProductRecovery} from "./product-recovery";
import { AdminCatalogCreate } from "./admin-catalog-create";
import {ProductOverview} from "./product-overview";
import { AdminCatalogManager } from "./admin-catalog-manager";
import { AdminCategories } from "./admin-categories";

type Product = StockMode & {
  kind?:"physical"|"digital"|"service";
  id: string;
  product_id: string;
  name: string;
  sku: string;
  state: string;
  is_active: boolean;
  price_rial: number | null;
  on_hand: number;
  reserved: number;
  image_url: string;
};
type BulkInput = { ids: string[]; price_rial?: number; state?: string; expected?: Record<string, {price_rial:number|null;compare_at_rial:number|null;state:string}> };
type BulkPreviewRow = { id: string; name: string; sku: string; price_rial: number | null; compare_at_rial: number | null; state: string; error: string };
type Category = { id: string; name: string; parent_id: string };
import type {ProductArea} from "@/lib/admin-navigation";
import { useAdminPermissions } from "./admin-shell";

const pageSize = 50;

export function AdminClient({ initialCategory = "", initialTab, initialProduct, focusMedia }: { focusMedia?:boolean; initialCategory?: string; initialTab?: ProductArea; initialProduct?: string } = {}) {
  const mayLeave=useMayLeave();
  const [pendingRows,setPendingRows]=useState<Set<string>>(()=>new Set());
  const editingRows=pendingRows.size>0;
  const reportEdit=useCallback((id:string,dirty:boolean)=>{
    setPendingRows(current=>{
      if(current.has(id)===dirty)return current;
      const next=new Set(current);
      if(dirty)next.add(id);else next.delete(id);
      return next;
    });
  },[]);
  const [localForm,setLocalForm]=useState<LocalForm>();
  const [formKey,setFormKey]=useState(0);
  function openForm(form?:LocalForm){
    setLocalForm(form);
    setFormKey(key=>key+1);
    setTab("create");
  }
  const canWrite = useAdminPermissions().includes("catalog.write");
  const [tab,setTab]=useState<"list"|ProductArea>(canWrite&&initialTab?initialTab:"list");
  const [products, setProducts] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [focusSection,setFocusSection]=useState(focusMedia?"admin-product-media":"");
  const [selectedProduct, setSelectedProduct] = useState<string | undefined>(initialProduct);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState(initialCategory);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    void api<Category[]>("/admin/categories", { signal: controller.signal })
      .then(setCategories)
      .catch(error => { if (!controller.signal.aborted) handleError(error); });
    return () => controller.abort();
  }, []);
  function addCategory(item:Category){
    setCategories(old=>old.some(row=>row.id===item.id)?old:[...old,item]);
  }
  function applyFilters(filters: AdminFilters) {
    setQuery(filters.q || "");
    setStateFilter(["active","draft","archived"].includes(filters.state) ? filters.state : "all");
    setCategoryFilter(filters.category || "");
    setPage(1);
    setSelected([]);
  }
  const filters = { q: query, state: stateFilter === "all" ? "" : stateFilter, category: categoryFilter };
  const urlReady = useAdminListUrl({ ...filters, page: String(page) }, values => {
    applyFilters(values);
    const parsed = Number(values.page);
    setPage(Number.isInteger(parsed) && parsed > 0 && parsed <= 2000000 ? parsed : 1);
  });
  const request = useRef(0);
  const catalogChanged = useRef(false);
  const [selected,setSelected] = useState<string[]>([]);
  const [action,setAction] = useState("price");
  const [bulkPrice,setBulkPrice] = useState("");
  const [busy,setBusy] = useState(false);
  const [preview,setPreview]=useState<{input:BulkInput;rows:BulkPreviewRow[]}>();
  const previewDialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(preview && !previewDialog.current?.open)previewDialog.current?.showModal()},[preview]);
  const handleError = (error: unknown) =>
    setMessage(
      error instanceof APIError &&
        (error.status === 401 || error.status === 403)
        ? "برای مشاهده این بخش باید با حساب مدیر وارد شوید."
        : error instanceof Error
          ? error.message
          : "دریافت داده‌ها انجام نشد",
    );
  const loadProducts = useCallback(async (signal?: AbortSignal) => {
    if (!urlReady) return;
    const version = ++request.current;
    try {
      const params = new URLSearchParams({
        include_drafts: "true",
        limit: String(pageSize + 1),
        offset: String((page - 1) * pageSize),
        q: query.trim(),
        state: stateFilter === "all" ? "" : stateFilter,
        category_id: categoryFilter,
      });
      const result = await api<Product[]>(`/admin/products?${params}`, { signal });
      if (version !== request.current) return;
      setSelected(ids => ids.filter(id => result.slice(0, pageSize).some(product => product.id === id)));
      setHasMore(result.length > pageSize);
      setProducts(result.slice(0, pageSize));
    } catch (error) {
      if (version === request.current && !signal?.aborted) {setProducts([]); setHasMore(false); handleError(error);}
    }
  }, [page,query,stateFilter,categoryFilter,urlReady]);
  useEffect(() => {
    const controller = new AbortController();
    const timer=setTimeout(() => void loadProducts(controller.signal),220);
    return () => {clearTimeout(timer); controller.abort(); request.current++;};
  }, [loadProducts]);
  async function updateProduct(
    product: Product,
    price: number | null,
    onHand: number,
  ) {
    if ((price !== null && (!Number.isSafeInteger(price) || price < 0)) || !Number.isSafeInteger(onHand) || onHand < 0) {
      setMessage("قیمت و موجودی باید عدد صحیح و نامنفی باشند.");
      throw new Error("قیمت یا موجودی معتبر نیست.");
    }
    const changes: { price_rial?: number; on_hand?: number; previous_stock?: number } = {};
    if (price !== null && price !== product.price_rial) changes.price_rial = price;
    if (!managedStock(product) && onHand !== product.on_hand) {
      changes.on_hand = onHand;
      changes.previous_stock = product.on_hand;
    }
    if (!Object.keys(changes).length) return;
    try {
      const saved = await api<Pick<Product, "price_rial" | "on_hand" | "reserved">>(`/admin/variants/${product.id}/quick`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      setMessage(`قیمت و موجودی «${product.name}» ذخیره شد.`);
      setProducts(items => items.map(item => item.id === product.id ? { ...item, ...saved } : item));
    } catch (error) {
      handleError(error);
      throw error;
    }
  }
  const visibleProducts = products;
  async function applyBulk() {
    const ids = action === "price" ? selected : [...new Set(products.filter(p=>selected.includes(p.id)).map(p=>p.product_id))];
    if (!ids.length || busy) return;
    const price = parseToman(bulkPrice) ?? 0;
    if (action === "price" && (!Number.isSafeInteger(price) || price <= 0)) {setMessage("قیمت مثبت به تومان وارد کنید.");return;}
    setBusy(true);
    try {
      const input:BulkInput=action==="price"?{ids,price_rial:price}:{ids,state:action};
      const params=new URLSearchParams({ids:input.ids.join(",")});
      if(input.price_rial!==undefined)params.set("price_rial",String(input.price_rial));
      if(input.state)params.set("state",input.state);
      const rows=await api<BulkPreviewRow[]>(`/admin/catalog/bulk/preview?${params}`);
      setPreview({input:{...input,expected:Object.fromEntries(rows.map(row=>[row.id,{price_rial:row.price_rial,compare_at_rial:row.compare_at_rial,state:row.state}]))},rows});
    } catch(error){handleError(error);} finally {setBusy(false);}
  }
  async function confirmBulk() {
    if(!preview || busy || preview.rows.some(row=>row.error))return;
    setBusy(true);
    try {
      await api("/admin/catalog/bulk",{method:"POST",body:JSON.stringify(preview.input)});
      setPreview(undefined);
      setSelected([]);
      setMessage("تغییرات گروهی ثبت شد.");
      await loadProducts();
    } catch(error){handleError(error);setPreview(undefined);} finally {setBusy(false);}
  }
  const uniqueProducts = new Set(products.map(product => product.product_id)).size;
  const activeProducts = new Set(products.filter(product => product.state === "active").map(product => product.product_id)).size;
  const outOfStock = products.filter(product => product.on_hand - product.reserved <= 0).length;
  return (
    <>
      {tab !== "create" && !(tab === "list" && selectedProduct) && <div className="admin-route-heading"><h1>محصولات</h1>{canWrite && <button className="admin-primary" type="button" onClick={() => mayLeave()&&openForm()}><CirclePlus size={18}/> محصول جدید</button>}</div>}
      {tab !== "create" && !(tab === "list" && selectedProduct) && <div className="admin-product-tabs" role="group" aria-label="بخش‌های محصولات">
        {([ ["list", "فهرست و قیمت"], ["brands", "برندها"], ["categories", "دسته‌بندی‌ها"], ["issues","نیازمند رسیدگی"], ["aliases","مترادف‌های جست‌وجو"] ] as const).filter(([value]) => canWrite || value === "list").map(([value, label]) => <button key={value} type="button" aria-pressed={tab === value} onClick={() => tab!==value&&mayLeave()&&setTab(value)}>{label}</button>)}
      </div>}
      <p role="status" className="admin-message">
        {message}
      </p>
      {preview && <dialog ref={previewDialog} className="admin-bulk-preview" onCancel={event=>{if(busy)event.preventDefault();else setPreview(undefined)}} onClose={()=>setPreview(undefined)} aria-labelledby="bulk-preview-title">
        <h2 id="bulk-preview-title">پیش‌نمایش تغییرات گروهی</h2>
        <p>{preview.rows.length.toLocaleString("fa-IR")} {preview.input.price_rial!==undefined?"تنوع":"محصول"}</p>
        <div className="table-wrap"><table><thead><tr><th>کالا / SKU</th><th>مقدار فعلی</th><th>مقدار جدید</th><th>بررسی</th></tr></thead>
          <tbody>{preview.rows.map(row=><tr key={row.id}><td data-label="کالا / SKU"><div>{row.name || row.id}<br/><bdi dir="ltr">{row.sku}</bdi></div></td>
            <td data-label="مقدار فعلی"><div>{preview.input.price_rial!==undefined?(row.price_rial===null?"ثبت نشده":displayToman(row.price_rial)+" تومان"):({active:"فعال",draft:"پیش‌نویس",archived:"بایگانی"}[row.state]||row.state)}</div></td>
            <td data-label="مقدار جدید"><div>{preview.input.price_rial!==undefined?displayToman(preview.input.price_rial)+" تومان":preview.input.state==="draft"?"پیش‌نویس":"بایگانی"}</div></td>
            <td data-label="بررسی"><div>{row.error || "آماده ثبت"}{row.compare_at_rial!==null&&<small>قیمت مقایسه‌ای {displayToman(row.compare_at_rial)} تومان</small>}</div></td>
          </tr>)}</tbody>
        </table></div>
        <div className="admin-row-actions"><button type="button" disabled={busy || preview.rows.some(row=>row.error)} onClick={()=>void confirmBulk()}>{busy?"در حال ثبت…":"تأیید و ثبت تغییرات"}</button><button type="button" disabled={busy} onClick={()=>setPreview(undefined)}>انصراف</button></div>
      </dialog>}
      {tab === "create" && <AdminCatalogCreate key={formKey} initial={localForm} reset={()=>openForm()} onNewCategory={addCategory} onBack={() => { setLocalForm(undefined); setSelectedProduct(undefined); setTab("list"); }} onProductCreated={(id, notice, focus) => { setLocalForm(undefined); setFocusSection(focus || ""); setMessage(notice); setSelectedProduct(id); setTab("list"); void loadProducts(); }} />}
      {tab === "list" && !selectedProduct && <section id="products" className="admin-products-workspace">
        {canWrite&&<LocalProductForms canLeave={mayLeave} resume={openForm}/>}
        {canWrite&&<ProductRecovery canLeave={mayLeave} open={id=>{setFocusSection("");setMessage("ذخیره کامل شد. پیش‌نویس را برای انتشار بررسی کنید.");setSelectedProduct(id);void loadProducts();}}/>}
        {products.length>0&&<div className="admin-catalog-kpis"><article><span><Boxes/></span><div><small>محصولات این صفحه</small><b>{uniqueProducts.toLocaleString("fa-IR")}</b></div></article><article><span><PackageCheck/></span><div><small>فعال و منتشرشده</small><b>{activeProducts.toLocaleString("fa-IR")}</b></div></article><article data-tone={outOfStock ? "warning" : "neutral"}><span><Archive/></span><div><small>تنوع ناموجود</small><b>{outOfStock.toLocaleString("fa-IR")}</b></div></article></div>}
        {editingRows&&<p role="status">پیش از جست‌وجو یا تغییر گروهی، ویرایش {pendingRows.size.toLocaleString("fa-IR")} ردیف را ذخیره یا لغو کنید.</p>}
        <div hidden={editingRows}><AdminSavedViews section="products" filters={filters} apply={applyFilters}/></div>
        <div className="admin-catalog-register">
        <div className="admin-catalog-toolbar"><label><Search size={18}/><input aria-label="جست‌وجوی نام، مدل، SKU یا بارکد" value={query} disabled={editingRows} onChange={event => {setPage(1);setSelected([]);setQuery(event.target.value);}} placeholder="جست‌وجوی نام، مدل، SKU یا بارکد…"/></label><label><Boxes size={17}/><select aria-label="فیلتر دسته‌بندی" value={categoryFilter} disabled={editingRows} onChange={event => {setPage(1);setSelected([]);setCategoryFilter(event.target.value);}}><option value="">همه دسته‌بندی‌ها</option>{categories.map(category => <option key={category.id} value={category.id}>{category.parent_id ? `— ${category.name}` : category.name}</option>)}</select></label><label><SlidersHorizontal size={17}/><select aria-label="فیلتر وضعیت" value={stateFilter} disabled={editingRows} onChange={event => {setPage(1);setSelected([]);setStateFilter(event.target.value);}}><option value="all">همه وضعیت‌ها</option><option value="active">فعال</option><option value="draft">پیش‌نویس</option><option value="archived">بایگانی</option></select></label></div>
        {canWrite && selected.length > 0 && <div className="operator-bulk" aria-label="ویرایش گروهی">
          <strong>{selected.length.toLocaleString("fa-IR")} تنوع انتخاب شده</strong>
          <select aria-label="عملیات گروهی" value={action} onChange={e=>setAction(e.target.value)}><option value="price">قیمت یکسان برای تنوع‌ها</option><option value="draft">انتقال محصول به پیش‌نویس</option><option value="archived">بایگانی محصول</option></select>
          {action==="price" && <input aria-label="قیمت گروهی به تومان" inputMode="numeric" placeholder="قیمت هر تنوع (تومان)" value={bulkPrice} onChange={e=>setBulkPrice(e.target.value)}/>}
          <button type="button" className="admin-primary" disabled={busy||editingRows} onClick={applyBulk}>{busy?"در حال ثبت…":"بررسی و اعمال"}</button>
        </div>}
        {visibleProducts.length ? <div className="table-wrap admin-product-table">
          <table>
            <thead>
              <tr>
                {canWrite && <th><input aria-label="انتخاب همه تنوع‌های این صفحه" type="checkbox" checked={selected.length > 0 && selected.length === products.filter(p=>p.id).length} onChange={e=>setSelected(e.target.checked?products.filter(p=>p.id).map(p=>p.id):[])}/></th>}
                <th className="admin-product-name-heading">محصول</th>
                <th>SKU</th>
                <th>قیمت (تومان)</th>
                <th>موجودی</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {visibleProducts.map((product) => (
                <ProductRow
                  key={[product.id || product.product_id,product.price_rial,product.on_hand].join(":")}
                  canWrite={canWrite} selected={selected.includes(product.id)} toggle={()=>setSelected(ids=>ids.includes(product.id)?ids.filter(id=>id!==product.id):[...ids,product.id])}
                  product={product}
                  save={updateProduct}
                  reportEdit={reportEdit}
                  edit={() => mayLeave()&&setSelectedProduct(product.product_id)}
                />
              ))}
            </tbody>
          </table>
        </div> : <div className="admin-empty compact"><h3>{query || stateFilter!=="all" || categoryFilter ? "محصولی با این فیلتر پیدا نشد" : "هنوز محصولی ثبت نشده است"}</h3><p>{query || stateFilter!=="all" || categoryFilter ? "عبارت جست‌وجو، دسته‌بندی یا وضعیت انتخابی را تغییر دهید." : canWrite?"از بالای صفحه «محصول جدید» را انتخاب کنید.":""}</p></div>}
        <div className="admin-pager">
          <span>صفحه {page.toLocaleString("fa-IR")}</span>
          <button
            disabled={editingRows||page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            صفحه قبل
          </button>
          <button
            disabled={editingRows||!hasMore}
            onClick={() => setPage((value) => value + 1)}
          >
            صفحه بعد
          </button>
        </div>
        </div>
      </section>}
      {tab==="list"&&selectedProduct&&!canWrite&&<ProductOverview key={selectedProduct} id={selectedProduct} close={()=>setSelectedProduct(undefined)}/>}
      {tab === "list" && selectedProduct && canWrite && (
        <AdminCatalogManager onNewCategory={addCategory}
          key={selectedProduct}
          focusSection={focusSection}
          productId={selectedProduct}
          onChanged={()=>{catalogChanged.current=true}}
          onClose={() => {setFocusSection("");setSelectedProduct(undefined);if(catalogChanged.current){catalogChanged.current=false;void loadProducts();}}}
        />
      )}
      {tab==="issues" && <CatalogIssues edit={(id,section)=>{setFocusSection(section);setSelectedProduct(id);setTab("list");}}/>}
      {tab==="aliases" && <CatalogAliases/>}
      {tab === "brands" && <AdminBrands />}
      {tab === "categories" && <AdminCategories key={initialCategory} initialCategory={initialCategory} />}
    </>
  );
}

function ProductRow({
  product,canWrite,selected,toggle,reportEdit,
  save,
  edit,
}: {
  reportEdit:(id:string,dirty:boolean)=>void;
  product: Product; canWrite:boolean; selected:boolean; toggle:()=>void;
  save: (product: Product, price: number | null, onHand: number) => Promise<void>;
  edit: () => void;
}) {
  const [price, setPrice] = useState(product.price_rial == null ? "" : displayToman(product.price_rial));
  const [onHand, setOnHand] = useState(String(product.on_hand));
  const [saving, setSaving] = useState(false);
  const [rowMessage, setRowMessage] = useState("");
  const rial=parseToman(price);
  const stock=Number(onHand);
  const invalidPrice=price===""?product.price_rial!=null:rial===null;
  const dirty=canWrite&&!!product.id&&(invalidPrice||rial!==(product.price_rial??null)||!onHand||stock!==product.on_hand);
  const problem=invalidPrice?(price?"قیمت را به تومان با حداکثر یک رقم اعشار وارد کنید.":"قیمت قبلی را وارد کنید یا تغییر را لغو کنید.")
    :!onHand||!Number.isSafeInteger(stock)||stock<0?"تعداد موجودی را وارد کنید. برای اتمام موجودی صفر بنویسید."
    :stock<product.reserved?"حداقل موجودی برابر تعداد رزروشده است ("+product.reserved.toLocaleString("fa-IR")+").":"";
  useNavigationGuard(dirty,saving);
  useEffect(()=>{
    reportEdit(product.id,dirty);
    return ()=>reportEdit(product.id,false);
  },[dirty,product.id,reportEdit]);
  return (
    <tr>
      {canWrite && <td><input aria-label={`انتخاب ${product.sku}`} type="checkbox" checked={selected} disabled={!product.id} onChange={toggle}/></td>}
      <td>
        <div className="admin-product-identity">
          <span className="admin-product-thumb" tabIndex={0}>
            {product.image_url ? <img src={publicMediaUrl(product.image_url)} alt="" loading="lazy"/> : <span className="admin-product-thumb-fallback"><ImageIcon/><small>بدون عکس</small></span>}
            <span className="admin-product-image-popover" aria-hidden="true">
              {product.image_url ? <img src={publicMediaUrl(product.image_url)} alt="" loading="lazy"/> : <span><ImageIcon/><small>تصویر محصول ثبت نشده است</small></span>}
            </span>
          </span>
          <strong>{product.name}</strong>{product.kind&&product.kind!=="physical"&&<small>{product.kind==="digital"?"فایل دانلودی":"خدمات"}</small>}<AdminDraftRecovery id={`product-list-price:${product.id}`} label={`قیمت و موجودی ${product.name}`} value={{price,onHand}} baseline={{price:product.price_rial,stock:product.on_hand}} dirty={dirty} enabled={canWrite} busy={saving} restore={v=>{setPrice(v.price);setOnHand(v.onHand)}}/>
        </div>
      </td>
      <td>
        <bdi dir="ltr">{product.sku}</bdi>
      </td>
      <td>
        {!canWrite?<span>{price||"ثبت نشده"}</span>:<input
          readOnly={saving || !product.id} type="text"
          inputMode="decimal"
          dir="ltr"
          aria-label={product.price_rial==null && !price ? "قیمت ثبت نشده" : "قیمت به تومان"}
          value={price}
          onBlur={()=>{const rial=parseToman(price);if(rial!==null)setPrice(displayToman(rial));}}
          placeholder="—"
          onChange={(event) => {setRowMessage("");setPrice(editToman(price,event.target.value,event.nativeEvent as InputEvent))}}
        />}
      </td>
      <td>
        {managedStock(product)?<ManagedStock readOnly={!canWrite} item={product}/>:!canWrite?<span>{product.on_hand.toLocaleString("fa-IR")}</span>:<input
          readOnly={saving || !product.id} type="number"
          min={product.reserved}
          aria-label="موجودی"
          value={onHand}
          onChange={(event) => {setRowMessage("");setOnHand(event.target.value)}}
        />}
        {(!product.is_active || product.on_hand <= product.reserved) && <small>ناموجود</small>}
      </td>
      <td><span className="admin-product-state" data-state={product.state}>{product.state === "active" ? "فعال" : product.state === "archived" ? "بایگانی" : "پیش‌نویس"}</span></td>
      <td>
        {canWrite ? <div className="admin-row-actions">
          <button
            type="button"
            disabled={!product.id || saving || !dirty || !!problem}
            onClick={async () => {
              setSaving(true);
              setRowMessage("");
              try {
                await save(product, rial, stock);
                setRowMessage("ذخیره شد");
              } catch (error) {
                setRowMessage(error instanceof Error ? error.message : "ذخیره نشد");
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "در حال ذخیره…" : "ذخیره سریع"}
          </button>
          {dirty&&<button type="button" className="secondary" disabled={saving} onClick={()=>{
            setPrice(product.price_rial==null?"":displayToman(product.price_rial));
            setOnHand(String(product.on_hand));
            setRowMessage("");
          }}>لغو تغییر</button>}
          {dirty&&problem&&<small role="alert">{problem}</small>}
          <button type="button" className="secondary" disabled={saving} onClick={edit}>
            ویرایش کامل
          </button>
          {rowMessage && <small role="status">{rowMessage}</small>}
        </div> : <button className="secondary" type="button" onClick={edit}>مشاهده جزئیات</button>}
      </td>
    </tr>
  );
}
