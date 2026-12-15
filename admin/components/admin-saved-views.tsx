"use client";

import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, Check, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";

export type AdminFilters = Record<string, string>;

// Keep filters shareable while retaining unrelated deep-link parameters.
export function useAdminListUrl(filters: AdminFilters, restore: (filters: AdminFilters) => void) {
  const [ready, setReady] = useState(false);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const keys = Object.keys(filters).join(",");
  const serialized = JSON.stringify(filters);
  useEffect(() => {
    function read() {
      const params = new URLSearchParams(location.search);
      restoreRef.current(Object.fromEntries(keys.split(",").map(key => [key, params.get(key) ?? ""])));
    }
    read();
    setReady(true);
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [keys]);
  useEffect(() => {
    if (!ready) return;
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(JSON.parse(serialized) as AdminFilters)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.href !== location.href) history.replaceState(history.state, "", url);
  }, [ready, serialized]);
  return ready;
}

type SavedView = { id: string; name: string; filters: AdminFilters };

export function AdminSavedViews({ section, filters, apply }: {
  section: "products" | "inventory" | "orders";
  filters: AdminFilters;
  apply: (filters: AdminFilters) => void;
}) {
  const [views, setViews] = useState<SavedView[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<SavedView[]>(`/admin/views/${section}`, { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setViews(items); })
      .catch(error => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "دریافت نماها انجام نشد."); });
    return () => controller.abort();
  }, [section]);

  useEffect(() => {
    const view = views.find(item => item.id === selected);
    if (view && Object.entries(filters).some(([key, value]) => (view.filters[key] || "") !== value)) setSelected("");
  }, [filters, selected, views]);

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const result = await api<{ id: string }>(`/admin/views/${section}`, {
        method: "POST", body: JSON.stringify({ name: name.trim(), filters }),
      });
      setViews(items => [...items.filter(item => item.id !== result.id), { ...result, name: name.trim(), filters }]);
      setSelected(result.id);
      setEditing(false);
      setMessage("نما برای حساب شما ذخیره شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره نما انجام نشد."); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await api(`/admin/views/${section}/${selected}`, { method: "DELETE" });
      setViews(items => items.filter(item => item.id !== selected));
      setSelected("");
      setMessage("نما حذف شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "حذف نما انجام نشد."); }
    finally { setBusy(false); }
  }

  if(!views.length&&!Object.values(filters).some(Boolean)&&!editing&&!message)return null;
  return <div className="admin-saved-views">
    {views.length>0&&<label><span>فیلترهای ذخیره‌شده</span><select aria-label="نماهای ذخیره‌شده" value={selected} disabled={busy} onChange={event => {
      const id = event.target.value;
      setSelected(id);
      const view = views.find(item => item.id === id);
      if (view) apply(view.filters);
    }}><option value="">انتخاب فیلتر</option>{views.map(view => <option key={view.id} value={view.id}>{view.name}</option>)}</select></label>}
    <button className="secondary" type="button" disabled={busy} onClick={() => { setName(""); setEditing(true); }}><BookmarkPlus size={16} aria-hidden="true"/>ذخیره فیلترهای فعلی</button>
    {selected && <button type="button" className="admin-view-delete secondary" disabled={busy} onClick={() => void remove()}><Trash2 size={16} aria-hidden="true"/>حذف نمای انتخاب‌شده</button>}
    {editing && <div className="admin-view-editor"><input aria-label="نام نما" maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="نام نما"/><button type="button" disabled={busy || !name.trim()} className="admin-view-save inventory-primary" onClick={() => void save()}><Check size={16} aria-hidden="true"/>ذخیره نما</button><button className="secondary" type="button" disabled={busy} onClick={() => setEditing(false)}><X size={16} aria-hidden="true"/>انصراف</button></div>}
    {message && <span role="status">{message}</span>}
  </div>;
}
