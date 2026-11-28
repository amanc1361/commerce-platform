import { cache } from "react";
import { palettePresets, validPalette } from "./palettes";

export const activePalette = cache(async () => {
  try {
    const api = (process.env.INTERNAL_API_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
    const response = await fetch(`${api}/storefront-palette`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      const { data } = await response.json();
      if (validPalette(data)) return data;
    }
  } catch {
    // Keep the storefront available if the palette endpoint is unavailable.
  }
  return palettePresets[0].colors;
});
