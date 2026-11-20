"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Palette } from "lucide-react";
import { api } from "@/lib/api";
import { createStorefrontClient } from "@/lib/storefront-client";

const storefront = createStorefrontClient(api);
import { editablePalette, paletteFields, palettePresets, paletteStyle, validPalette } from "@/lib/palettes";

export function AdminPalette() {
  const [colors, setColors] = useState(() => [...palettePresets[0].colors]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    storefront.palette().then(saved => {
      if (!active) return;
      if (validPalette(saved)) setColors(saved);
      setReady(true);
    }).catch(() => {
      if (active) setMessage("پالت فعال دریافت نشد. صفحه را دوباره بارگذاری کنید.");
    });
    return () => { active = false; };
  }, []);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy || !validPalette(colors)) return;
    setBusy(true);
    setMessage("");
    try {
      await api("/admin/storefront-palette", { method: "PUT", body: JSON.stringify({ colors }) });
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "انتشار پالت انجام نشد.");
      setBusy(false);
    }
  }

  const editable = editablePalette(colors);
  return (
    <form className="content-admin-card palette-editor" onSubmit={publish}>
      <div className="admin-section-title"><div><h2>پالت فروشگاه</h2><p>یک پالت انتخاب کنید یا رنگ‌ها را تغییر دهید. با انتشار، پالت برای همه کاربران سایت فعال می‌شود.</p></div><Palette aria-hidden="true"/></div>
      <fieldset disabled={!ready || busy}>
        <legend>پالت‌های آماده</legend>
        <div className="palette-presets">
          {palettePresets.map(preset => (
            <button type="button" key={preset.name} style={paletteStyle(preset.colors)}
              aria-pressed={preset.colors.every((color, index) => color.toLowerCase() === colors[index].toLowerCase())}
              onClick={() => setColors([...preset.colors])}>
              {preset.name}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={!ready || busy}>
        <legend>رنگ‌های سفارشی</legend>
        <div className="palette-fields">
          {paletteFields.map(([key, label], index) => (
            <label key={key}>{label}
              <input type="color" value={editable[index]} onChange={event => {
                const value = event.currentTarget.value;
                setColors(current => (index < 7 ? current : editablePalette(current))
                  .map((color, i) => i === index ? value : color));
              }} />
              <bdi>{editable[index].toUpperCase()}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="palette-preview" style={paletteStyle(colors)}>
        <header>پیش‌نمایش منو</header>
        <div><strong>کارت محصول</strong><span>دکمه خرید</span></div>
      </div>
      <button disabled={!ready || busy}>{busy ? "در حال انتشار…" : "انتشار پالت در سایت"}</button>
      <p role="status">{message}</p>
    </form>
  );
}
