import type { Collection, ContentPage, HeroSlide } from "./types";

function apiBase() {
  const configured = process.env.INTERNAL_API_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  if (process.env.NODE_ENV !== "production") {
    return (process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:8080/api/v1").replace(/\/$/, "");
  }
  throw new Error("INTERNAL_API_URL تنظیم نشده است.");
}

export async function getContentPage(slug: string): Promise<ContentPage | undefined> {
  const response = await fetch(`${apiBase()}/content-pages/${encodeURIComponent(decodeURIComponent(slug))}`, { next: { revalidate: 60 } });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`دریافت صفحه ناموفق بود (${response.status}).`);
  return (await response.json()).data;
}

export async function getCollections(): Promise<Collection[]> {
  const response = await fetch(`${apiBase()}/collections`, { cache: "no-store" });
  if (!response.ok) return [];
  const body = await response.json();
  return Array.isArray(body.data) ? body.data : [];
}
export async function getHeroSlides(): Promise<HeroSlide[]> {
  const response = await fetch(`${apiBase()}/hero-slides`, { cache: "no-store" });
  if (!response.ok) return [];
  const body = await response.json();
  return Array.isArray(body.data) ? body.data : [];
}
