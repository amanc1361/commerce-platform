"use client";

import {AdminSettingsLastChange} from "./admin-settings-last-change";

import { useEffect, useState, type FormEvent } from "react";
import { Palette } from "lucide-react";
import { api } from "@/lib/api";
import { createStorefrontClient } from "@/lib/storefront-client";
import { basePalette, editablePalette, isPeriwinkleMist, matchesPalette, paletteFields, palettePresets, paletteStyle, validPalette } from "@/lib/palettes";

const storefront = createStorefrontClient(api);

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
      <AdminSettingsLastChange section="appearance"/><div className="palette-preview" style={paletteStyle(colors)} data-palette={isPeriwinkleMist(colors) ? "periwinkle-mist" : undefined}>
        <header>پیش‌نمایش منو</header>
        <div><strong>کارت محصول</strong><span className="palette-preview-stock">موجود</span><span className="palette-preview-cart">افزودن به سبد</span></div>
      </div>
      <fieldset disabled={!ready || busy}>
        <legend>پالت‌های آماده</legend>
        <div className="palette-presets">
          {palettePresets.map(preset => (
            <button type="button" key={preset.name} style={paletteStyle(preset.colors)}
              aria-pressed={matchesPalette(colors, preset.colors) || (preset.colors.length === paletteFields.length && matchesPalette(editable, preset.colors))}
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
                setColors(current => (index < 7 ? current : index < 12 && !isPeriwinkleMist(current) ? basePalette(current) : editablePalette(current))
                  .map((color, i) => i === index ? value : color));
              }} />
              <bdi>{editable[index].toUpperCase()}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
      <button disabled={!ready || busy}>{busy ? "در حال انتشار…" : "انتشار پالت در سایت"}</button>
      <p role="status">{message}</p>
    </form>
  );
}
