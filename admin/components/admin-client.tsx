"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Boxes, CirclePlus, PackageCheck, Search, SlidersHorizontal } from "lucide-react";
import { api, APIError } from "@/lib/api";
import { toLatinDigits } from "@/lib/format";
import {CatalogIssues,CatalogAliases} from "./catalog-operations";
import { AdminBrands } from "./admin-brands";
import { AdminCatalogCreate } from "./admin-catalog-create";
import { AdminCatalogManager } from "./admin-catalog-manager";
import { AdminCategories } from "./admin-categories";

type Product = {
  id: string;
  product_id: string;
  name: string;
  sku: string;
  state: string;
  is_active: boolean;
  price_rial: number | null;
  on_hand: number;
  reserved: number;
};
import { useAdminPermissions } from "./admin-shell";

const pageSize = 50;

export function AdminClient() {
  const [tab, setTab] = useState<"list" | "create" | "brands" | "categories" | "issues" | "aliases">("list");
  const [products, setProducts] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [focusSection,setFocusSection]=useState("");
  const [selectedProduct, setSelectedProduct] = useState<string>();
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const canWrite = useAdminPermissions().includes("catalog.write");
  const request = useRef(0);
  const [selected,setSelected] = useState<string[]>([]);
  const [action,setAction] = useState("price");
  const [bulkPrice,setBulkPrice] = useState("");
  const [busy,setBusy] = useState(false);
  const handleError = (error: unknown) =>
    setMessage(
      error instanceof APIError &&
        (error.status === 401 || error.status === 403)
        ? "برای مشاهده این بخش باید با حساب مدیر وارد شوید."
        : error instanceof Error
          ? error.message
          : "دریافت داده‌ها انجام نشد",
    );
  const loadProducts = useCallback(async () => {
    const version = ++request.current;
    try {
      const result = await api<Product[]>(`/admin/products?limit=${pageSize + 1}&offset=${(page - 1) * pageSize}&q=${encodeURIComponent(query.trim())}&state=${stateFilter === "all" ? "" : stateFilter}`);
      if (version !== request.current) return;
      setSelected([]);
      setHasMore(result.length > pageSize);
      setProducts(result.slice(0, pageSize));
    } catch (error) {
      if (version === request.current) {setProducts([]); setHasMore(false); handleError(error);}
    }
  }, [page,query,stateFilter]);
  useEffect(() => {
    const timer=setTimeout(() => void loadProducts(),180);
    return () => {clearTimeout(timer); request.current++;};
  }, [loadProducts]);
  async function updateProduct(
    product: Product,
    price: number | null,
    onHand: number,
  ) {
    try {
      const detail = await api<{
        variants: Array<{
          id: string;
          sku: string;
          title: string;
          barcode: string;
          is_active: boolean;
          weight_grams: number | null;
          price_rial: number | null;
          compare_at_rial: number | null;
          on_hand: number;
          options: Record<string, string>;
        }>;
      }>(`/admin/products/${product.product_id}`);
      const variant = detail.variants.find((item) => item.id === product.id);
      if (!variant) throw new Error("تنوع محصول پیدا نشد.");
      await api(`/admin/variants/${product.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...variant,
          price_rial: price ?? 0,
          on_hand: onHand,
          option_ids: Object.values(variant.options),
        }),
      });
      setMessage("تنوع محصول به‌روزرسانی شد.");
      await loadProducts();
    } catch (error) {
      handleError(error);
    }
  }
  const visibleProducts = products;
  async function applyBulk() {
    const ids = action === "price" ? selected : [...new Set(products.filter(p=>selected.includes(p.id)).map(p=>p.product_id))];
    if (!ids.length || busy) return;
    const price = Number(toLatinDigits(bulkPrice));
    if (action === "price" && (!Number.isSafeInteger(price) || price <= 0)) {setMessage("قیمت مثبت به ریال وارد کنید.");return;}
    const summary = action === "price" ? `قیمت هر یک از ${ids.length} تنوع به ${price.toLocaleString("fa-IR")} ریال تغییر کند؟` : `وضعیت انتشار ${ids.length} محصول با همه تنوع‌های آن تغییر کند؟`;
    if (!window.confirm(summary)) return;
    setBusy(true);
    try {
      await api("/admin/catalog/bulk",{method:"POST",body:JSON.stringify(action==="price"?{ids,price_rial:price}:{ids,state:action})});
      setMessage("تغییرات گروهی ثبت شد.");await loadProducts();
    } catch(error){handleError(error);} finally {setBusy(false);}
  }
  const uniqueProducts = new Set(products.map(product => product.product_id)).size;
  const activeProducts = new Set(products.filter(product => product.state === "active").map(product => product.product_id)).size;
  const outOfStock = products.filter(product => product.on_hand - product.reserved <= 0).length;
  return (
    <>
      {tab !== "create" && <div className="admin-route-heading"><h1>محصولات</h1>{canWrite && <button className="admin-primary" type="button" onClick={() => setTab("create")}><CirclePlus size={18}/> محصول جدید</button>}</div>}
      <div className="admin-product-tabs" role="group" aria-label="بخش‌های محصولات">
        {([ ["list", "فهرست و قیمت"], ["create", "افزودن"], ["brands", "برندها"], ["categories", "دسته‌بندی‌ها"], ["issues","نیازمند رسیدگی"], ["aliases","مترادف‌های جست‌وجو"] ] as const).filter(([value]) => canWrite || value === "list").map(([value, label]) => <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>)}
      </div>
      <p role="status" className="admin-message">
        {message}
      </p>
      {tab === "create" && <AdminCatalogCreate onBack={() => { setSelectedProduct(undefined); setTab("list"); }} onProductCreated={(id, notice) => { setMessage(notice); setSelectedProduct(id); setTab("list"); void loadProducts(); }} />}
      {tab === "list" && !selectedProduct && <section id="products" className="admin-products-workspace">
        <div className="admin-catalog-kpis"><article><span><Boxes/></span><div><small>محصولات این صفحه</small><b>{uniqueProducts.toLocaleString("fa-IR")}</b></div></article><article><span><PackageCheck/></span><div><small>فعال و منتشرشده</small><b>{activeProducts.toLocaleString("fa-IR")}</b></div></article><article data-tone={outOfStock ? "warning" : "neutral"}><span><Archive/></span><div><small>تنوع ناموجود</small><b>{outOfStock.toLocaleString("fa-IR")}</b></div></article></div>
        <div className="admin-catalog-register">
        <div className="admin-catalog-toolbar"><label><Search size={18}/><input aria-label="جست‌وجوی نام یا SKU" value={query} onChange={event => {setPage(1);setSelected([]);setQuery(event.target.value);}} placeholder="جست‌وجوی نام یا SKU…"/></label><label><SlidersHorizontal size={17}/><select aria-label="فیلتر وضعیت" value={stateFilter} onChange={event => {setPage(1);setSelected([]);setStateFilter(event.target.value);}}><option value="all">همه وضعیت‌ها</option><option value="active">فعال</option><option value="draft">پیش‌نویس</option><option value="archived">بایگانی</option></select></label></div>
        {canWrite && selected.length > 0 && <div className="operator-bulk" aria-label="ویرایش گروهی">
          <strong>{selected.length.toLocaleString("fa-IR")} تنوع انتخاب شده</strong>
          <select aria-label="عملیات گروهی" value={action} onChange={e=>setAction(e.target.value)}><option value="price">قیمت یکسان برای تنوع‌ها</option><option value="draft">انتقال محصول به پیش‌نویس</option><option value="archived">بایگانی محصول</option></select>
          {action==="price" && <input aria-label="قیمت گروهی به ریال" inputMode="numeric" placeholder="قیمت هر تنوع (ریال)" value={bulkPrice} onChange={e=>setBulkPrice(e.target.value)}/>}
          <button type="button" className="admin-primary" disabled={busy} onClick={applyBulk}>{busy?"در حال ثبت…":"بررسی و اعمال"}</button>
        </div>}
        {visibleProducts.length ? <div className="table-wrap admin-product-table">
          <table>
            <thead>
              <tr>
                {canWrite && <th><input aria-label="انتخاب همه تنوع‌های این صفحه" type="checkbox" checked={selected.length === products.length} onChange={e=>setSelected(e.target.checked?products.map(p=>p.id):[])}/></th>}
                <th>محصول</th>
                <th>SKU</th>
                <th>قیمت (ریال)</th>
                <th>موجودی</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {visibleProducts.map((product) => (
                <ProductRow
                  key={[product.id,product.price_rial,product.on_hand].join(":")}
                  canWrite={canWrite} selected={selected.includes(product.id)} toggle={()=>setSelected(ids=>ids.includes(product.id)?ids.filter(id=>id!==product.id):[...ids,product.id])}
                  product={product}
                  save={updateProduct}
                  edit={() => setSelectedProduct(product.product_id)}
                />
              ))}
            </tbody>
          </table>
        </div> : <div className="admin-empty compact"><h3>{query || stateFilter!=="all" ? "محصولی با این فیلتر پیدا نشد" : "هنوز محصولی ثبت نشده است"}</h3><p>{query || stateFilter!=="all" ? "عبارت جست‌وجو یا وضعیت انتخابی را تغییر دهید." : "اولین محصول را بسازید و تصاویر و محتوای آن را تکمیل کنید."}</p>{canWrite && !query && stateFilter==="all" && <button type="button" className="admin-primary" onClick={() => setTab("create")}>افزودن محصول</button>}</div>}
        <div className="admin-pager">
          <span>صفحه {page.toLocaleString("fa-IR")}</span>
          <button
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            صفحه قبل
          </button>
          <button
            disabled={!hasMore}
            onClick={() => setPage((value) => value + 1)}
          >
            صفحه بعد
          </button>
        </div>
        </div>
      </section>}
      {tab === "list" && selectedProduct && (
        <AdminCatalogManager
          focusSection={focusSection}
          productId={selectedProduct}
          onChanged={loadProducts}
          onClose={() => {setFocusSection("");setSelectedProduct(undefined);}}
        />
      )}
      {tab==="issues" && <CatalogIssues edit={(id,section)=>{setFocusSection(section);setSelectedProduct(id);setTab("list");}}/>}
      {tab==="aliases" && <CatalogAliases/>}
      {tab === "brands" && <AdminBrands />}
      {tab === "categories" && <AdminCategories />}
    </>
  );
}

function ProductRow({
  product,canWrite,selected,toggle,
  save,
  edit,
}: {
  product: Product; canWrite:boolean; selected:boolean; toggle:()=>void;
  save: (product: Product, price: number | null, onHand: number) => void;
  edit: () => void;
}) {
  const [price, setPrice] = useState(product.price_rial?.toString() ?? "");
  const [onHand, setOnHand] = useState(product.on_hand);
  return (
    <tr>
      {canWrite && <td><input aria-label={`انتخاب ${product.sku}`} type="checkbox" checked={selected} onChange={toggle}/></td>}
      <td>{product.name}</td>
      <td>
        <bdi dir="ltr">{product.sku}</bdi>
      </td>
      <td>
        <input
          readOnly={!canWrite} type="text"
          inputMode="numeric"
          dir="ltr"
          aria-label={price === "" ? "قیمت ثبت نشده" : "قیمت به ریال"}
          value={price === "" ? "" : price.replace(/\B(?=(\d{3})+(?!\d))/g, "٬").replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)])}
          placeholder="—"
          onChange={(event) => setPrice(toLatinDigits(event.target.value).replace(/[^0-9]/g, ""))}
        />
      </td>
      <td>
        <input
          readOnly={!canWrite} type="number"
          min="0"
          aria-label="موجودی"
          value={onHand}
          onChange={(event) => setOnHand(Number(event.target.value))}
        />
      </td>
      <td><span className="admin-product-state" data-state={product.state}>{product.state === "active" ? "فعال" : product.state === "archived" ? "بایگانی" : "پیش‌نویس"}</span></td>
      <td>
        {canWrite ? <div className="admin-row-actions">
          <button
            onClick={() =>
              save(product, price === "" ? null : Number(price), onHand)
            }
          >
            ذخیره سریع
          </button>
          <button className="secondary" onClick={edit}>
            ویرایش کامل
          </button>
        </div> : "فقط مشاهده"}
      </td>
    </tr>
  );
}
