import {useEffect, useState} from "react";
import {api} from "@/lib/api";

export type ProductChoice = {product_id: string; name: string; sku: string};

export function useAdminProductSearch(query: string, enabled = true) {
  const [products, setProducts] = useState<ProductChoice[]>([]);
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({group: "product", limit: "25", q: query.trim()});
        const results = await api<ProductChoice[]>(`/admin/products?${params}`);
        if (current) {
          setProducts(results);
          setStatus(results.length ? "" : "محصولی پیدا نشد.");
        }
      } catch {
        if (current) {
          setProducts([]);
          setStatus("جست‌وجوی محصولات انجام نشد.");
        }
      }
    }, 180);
    return () => { current = false; clearTimeout(timer); };
  }, [enabled, query]);
  return {products, status};
}
