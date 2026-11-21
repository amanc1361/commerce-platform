import { cache } from "react";
import type { StoreProfile } from "./storefront-client";

export const getStoreProfile = cache(async (): Promise<StoreProfile | undefined> => {
  try {
    const base = (process.env.INTERNAL_API_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
    const response = await fetch(`${base}/store-profile`, { cache: "no-store", signal: AbortSignal.timeout(1500) });
    if (response.ok) return (await response.json()).data as StoreProfile;
  } catch {
    // The template can render its defaults while the profile is unavailable.
  }
});
