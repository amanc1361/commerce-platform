import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-shell";
import type { StoreProfile } from "@/lib/storefront-client";
import "../admin-imports.css";
import "../admin-analytics.css";
import "../admin-layout.css";
import "../hero-management.css";
import "../category-admin.css";
import "../admin-brands.css";
import "../admin-integrations.css";
import "../admin-torob.css";
import "../admin-modern.css";
import "../admin-variant-matrix.css";
import "../product-workbench.css";
import "../storefront-content.css";
import "../work-panel.css";

async function storeName() {
  const base = (process.env.INTERNAL_API_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
  try {
    const response = await fetch(`${base}/store-profile`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      const { data } = await response.json() as { data: StoreProfile };
      if (data.name.trim()) return data.name;
    }
  } catch {
    // An unavailable profile should not prevent access to the admin tools.
  }
  return process.env.STORE_DISPLAY_NAME?.trim() || "مدیریت فروشگاه";
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell
    storeName={await storeName()}
    customerDestination="/admin-login"
    storefrontHref={process.env.ADMIN_STOREFRONT_URL}
  >{children}</AdminShell>;
}
