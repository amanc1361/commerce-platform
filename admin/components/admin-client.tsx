"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, Boxes, CirclePlus, PackageCheck, Search, SlidersHorizontal } from "lucide-react";
import { api, APIError } from "@/lib/api";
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
const pageSize = 50;

export function AdminClient() {
  const [tab, setTab] = useState<"list" | "create" | "brands" | "categories">("list");
  const [products, setProducts] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<string>();
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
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
    try {
      const result = await api<Product[]>(`/admin/products?limit=${pageSize + 1}&offset=${(page - 1) * pageSize}`);
      setHasMore(result.length > pageSize);
      setProducts(result.slice(0, pageSize));
    } catch (error) {
      handleError(error);
    }
  }, [page]);
  useEffect(() => {
    void loadProducts();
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
  const pages = page + (hasMore ? 1 : 0);
  const visibleProducts = products.filter(product => (stateFilter === "all" || product.state === stateFilter) && (!query.trim() || `${product.name} ${product.sku}`.toLocaleLowerCase("fa").includes(query.trim().toLocaleLowerCase("fa"))));
  const uniqueProducts = new Set(products.map(product => product.product_id)).size;
  const activeProducts = new Set(products.filter(product => product.state === "active").map(product => product.product_id)).size;
  const outOfStock = products.filter(product => product.on_hand - product.reserved <= 0).length;
  return (
    <>
      <div className="admin-product-command"><div><span>مدیریت کاتالوگ</span><h2>محصولات فروشگاه</h2><p>ثبت، تکمیل و انتشار محصولات از یک فضای کاری یکپارچه.</p></div><button className="admin-primary" type="button" onClick={() => setTab("create")}><CirclePlus size={18}/> محصول جدید</button></div>
      <div className="admin-product-tabs" role="group" aria-label="بخش‌های محصولات">
        {([ ["list", "فهرست و قیمت"], ["create", "افزودن"], ["brands", "برندها"], ["categories", "دسته‌بندی‌ها"] ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>)}
      </div>
      <p role="status" className="admin-message">
        {message}
      </p>
      {tab === "create" && <AdminCatalogCreate onProductCreated={(id, notice) => { setMessage(notice); setSelectedProduct(id); setTab("list"); void loadProducts(); }} />}
      {tab === "list" && !selectedProduct && <section id="products" className="admin-products-workspace">
        <div className="admin-catalog-kpis"><article><span><Boxes/></span><div><small>محصولات این صفحه</small><b>{uniqueProducts.toLocaleString("fa-IR")}</b></div></article><article><span><PackageCheck/></span><div><small>فعال و منتشرشده</small><b>{activeProducts.toLocaleString("fa-IR")}</b></div></article><article data-tone={outOfStock ? "warning" : "neutral"}><span><Archive/></span><div><small>تنوع ناموجود</small><b>{outOfStock.toLocaleString("fa-IR")}</b></div></article></div>
        <div className="admin-catalog-toolbar"><label><Search size={18}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="جست‌وجوی نام یا SKU…"/></label><label><SlidersHorizontal size={17}/><select value={stateFilter} onChange={event => setStateFilter(event.target.value)}><option value="all">همه وضعیت‌ها</option><option value="active">فعال</option><option value="draft">پیش‌نویس</option><option value="archived">بایگانی</option></select></label><span>صفحه {page.toLocaleString("fa-IR")} از {pages.toLocaleString("fa-IR")}</span></div>
        {visibleProducts.length ? <div className="table-wrap admin-product-table">
          <table>
            <thead>
              <tr>
                <th>محصول</th>
                <th>SKU</th>
                <th>قیمت (ریال)</th>
                <th>موجودی</th>
                <th>وضعیت</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleProducts.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  save={updateProduct}
                  edit={() => setSelectedProduct(product.product_id)}
                />
              ))}
            </tbody>
          </table>
        </div> : <div className="admin-empty compact"><h3>{products.length ? "محصولی با این فیلتر پیدا نشد" : "هنوز محصولی ثبت نشده است"}</h3><p>{products.length ? "عبارت جست‌وجو یا وضعیت انتخابی را تغییر دهید." : "اولین محصول را بسازید و تصاویر و محتوای آن را تکمیل کنید."}</p>{!products.length && <button type="button" className="admin-primary" onClick={() => setTab("create")}>افزودن محصول</button>}</div>}
        <div className="admin-pager">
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
      </section>}
      {tab === "list" && selectedProduct && (
        <AdminCatalogManager
          productId={selectedProduct}
          onChanged={loadProducts}
          onClose={() => setSelectedProduct(undefined)}
        />
      )}
      {tab === "brands" && <AdminBrands />}
      {tab === "categories" && <AdminCategories />}
    </>
  );
}

function ProductRow({
  product,
  save,
  edit,
}: {
  product: Product;
  save: (product: Product, price: number | null, onHand: number) => void;
  edit: () => void;
}) {
  const [price, setPrice] = useState(product.price_rial?.toString() ?? "");
  const [onHand, setOnHand] = useState(product.on_hand);
  return (
    <tr>
      <td>{product.name}</td>
      <td>
        <bdi dir="ltr">{product.sku}</bdi>
      </td>
      <td>
        <input
          type="number"
          min="0"
          value={price}
          placeholder="نامشخص"
          onChange={(event) => setPrice(event.target.value)}
        />
      </td>
      <td>
        <input
          type="number"
          min="0"
          value={onHand}
          onChange={(event) => setOnHand(Number(event.target.value))}
        />
      </td>
      <td><span className="admin-product-state" data-state={product.state}>{product.state === "active" ? "فعال" : product.state === "archived" ? "بایگانی" : "پیش‌نویس"}</span></td>
      <td>
        <div className="admin-row-actions">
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
        </div>
      </td>
    </tr>
  );
}
