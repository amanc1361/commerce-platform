import "./seo-workspace.css";
import type { Metadata, Viewport } from "next";
import { getStoreProfile } from "@/lib/store-profile";
import { palettePresets, paletteStyle, validPalette } from "@/lib/palettes";
import "./palette.css";
import "./globals.css";
import "./commerce.css";
import "./promotions.css";
import "./after-sales.css";
import "./reviews.css";
import "./catalog-experience.css";
import "./storefront-refinement.css";
import "./content-management.css";
import "./campaign-hero.css";
import "./wishlist.css";
import "./olive-theme.css";
import "./palette-roles.css";
import "./admin-workspace.css";

export async function generateMetadata(): Promise<Metadata> {
  const profile = await getStoreProfile();
  const store = profile?.name || process.env.STORE_DISPLAY_NAME || "مدیریت فروشگاه";
  return { title: { default: store, template: `%s | ${store}` }, robots: {index:false, follow:false},
    ...(profile?.favicon_url && {icons:{icon:profile.favicon_url}}) };
}

export const viewport: Viewport = { colorScheme: "light" };
export const dynamic = "force-dynamic";

async function activePalette() {
  try {
    const api = (process.env.INTERNAL_API_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
    const response = await fetch(`${api}/storefront-palette`, { cache: "no-store", signal: AbortSignal.timeout(1500) });
    if (response.ok) {
      const { data } = await response.json();
      if (validPalette(data)) return data;
    }
  } catch {
    // Keep the storefront available if the palette endpoint is unavailable.
  }
  return palettePresets[0].colors;
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const colors = await activePalette();
  return (
    <html lang="fa-IR" dir="rtl" style={paletteStyle(colors)} data-palette-roles={colors.length > 7 ? "" : undefined}>
      <body><a className="skip" href="#main">رفتن به محتوای اصلی</a>{children}</body>
    </html>
  );
}

