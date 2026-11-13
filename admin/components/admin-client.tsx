"use client";

import { useCallback, useEffect, useState } from "react";
import { api, APIError } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { AdminAnalytics } from "./admin-analytics";
import { AdminBrands } from "./admin-brands";
import { AdminCatalogCreate } from "./admin-catalog-create";
import { AdminCatalogManager } from "./admin-catalog-manager";
import { AdminCategories } from "./admin-categories";
import { AdminImports } from "./admin-imports";
import { AdminInventory } from "./admin-inventory";
import { AdminOrders } from "./admin-orders";
import { AdminPromotions } from "./admin-promotions";
import { AdminReturns } from "./admin-returns";
import { AdminReviews } from "./admin-reviews";
import { AdminContent } from "./admin-content";
import { AdminAccess } from "./admin-access";

type Summary = {
  products: number;
  orders: number;
  low_stock: number;
  revenue_rial: number;
};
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
  const [summary, setSummary] = useState<Summary>();
  const [products, setProducts] = useState<Product[]>([]);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<string>();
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
      setProducts(
        await api<Product[]>(
          `/admin/products?limit=${pageSize}&offset=${(page - 1) * pageSize}`,
        ),
      );
    } catch (error) {
      handleError(error);
    }
  }, [page]);
  useEffect(() => {
    void api<Summary>("/admin/summary").then(setSummary).catch(handleError);
  }, []);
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
  const pages = Math.max(1, Math.ceil((summary?.products || 0) / pageSize));
  return (
    <>
      <AdminAnalytics />
      <p role="status" className="admin-message">
        {message}
      </p>
      {summary && (
        <div className="admin-stats">
          <article>
            <span>محصول فعال</span>
            <b>{summary.products.toLocaleString("fa-IR")}</b>
          </article>
          <article>
            <span>سفارش</span>
            <b>{summary.orders.toLocaleString("fa-IR")}</b>
          </article>
          <article>
            <span>کم‌موجود</span>
            <b>{summary.low_stock.toLocaleString("fa-IR")}</b>
          </article>
          <article>
            <span>فروش</span>
            <b>{formatPrice(summary.revenue_rial)}</b>
          </article>
        </div>
      )}
      <AdminOrders />
      <AdminReturns />
      <AdminReviews />
      <AdminInventory />
      <AdminPromotions />
      <AdminContent />
      <AdminAccess />
      <AdminCatalogCreate onProductCreated={loadProducts} />
      <section id="products">
        <h2>تنوع‌ها و قیمت</h2>
        <p>
          {products.length
            ? `صفحه ${page.toLocaleString("fa-IR")} از ${pages.toLocaleString("fa-IR")}`
            : "هنوز محصولی در ساختار جدید ثبت نشده است."}
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>محصول</th>
                <th>SKU</th>
                <th>قیمت (ریال)</th>
                <th>موجودی</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  save={updateProduct}
                  edit={() => setSelectedProduct(product.product_id)}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="admin-pager">
          <button
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            صفحه قبل
          </button>
          <button
            disabled={page >= pages}
            onClick={() => setPage((value) => value + 1)}
          >
            صفحه بعد
          </button>
        </div>
      </section>
      {selectedProduct && (
        <AdminCatalogManager
          productId={selectedProduct}
          onChanged={loadProducts}
          onClose={() => setSelectedProduct(undefined)}
        />
      )}
      <AdminImports />
      <AdminBrands />
      <AdminCategories />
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
