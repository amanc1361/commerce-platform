"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, FileText, GripVertical, ImageIcon, LoaderCircle, Pencil, Star, Trash2, UploadCloud } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { api } from "@/lib/api";
import { uploadProductImage } from "@/lib/admin-media";

type Media = { id: string; variant_id: string; kind: "image" | "video" | "document"; url: string; alt: string; mime_type: string; position: number; is_primary: boolean };
type Variant = { id: string; title: string; sku: string };

export function AdminMediaManager({ productId, items, variants, refresh }: { productId: string; items: Media[]; variants: Variant[]; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Array<{ file: File; preview: string }>>([]);
  const [draggedId, setDraggedId] = useState("");
  const [dragOverId, setDragOverId] = useState("");
  const ordered = [...items].sort((a, b) => a.position - b.position);
  const images = ordered.filter(item => item.kind === "image");

  async function upload(files: FileList | File[]) {
    const selected = Array.from(files);
    if (!selected.length) return;
    const invalid = selected.find(file => !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type));
    if (invalid) { setMessage(`فرمت «${invalid.name}» پشتیبانی نمی‌شود. JPG، PNG، WebP یا GIF انتخاب کنید.`); return; }
    setBusy(true);
    let completed = 0;
    try {
      const nextPosition = Math.max(-1, ...items.map(item => item.position)) + 1;
      for (const [index, file] of selected.entries()) {
        setMessage(`در حال بارگذاری تصویر ${index + 1} از ${selected.length}…`);
        await uploadProductImage(productId, file, nextPosition + index, !items.some(item => item.is_primary && item.kind === "image" && !item.variant_id) && index === 0);
        completed++;
      }
      setMessage(`${completed.toLocaleString("fa-IR")} تصویر به گالری اضافه شد.`);
    } catch (error) {
      setMessage(`${completed.toLocaleString("fa-IR")} تصویر ذخیره شد. ${error instanceof Error ? error.message : "بارگذاری تصویر بعدی انجام نشد."}`);
    } finally {
      setBusy(false);
      setPending(current => { current.forEach(item => URL.revokeObjectURL(item.preview)); return []; });
      await refresh();
    }
  }
  const dropzone = useDropzone({
    accept: { "image/jpeg": [".jpg", ".jpeg"], "image/png": [".png"], "image/webp": [".webp"], "image/gif": [".gif"] },
    disabled: busy,
    onDropAccepted: files => { setPending(files.map(file => ({ file, preview: URL.createObjectURL(file) }))); void upload(files); },
    onDropRejected: () => setMessage("فقط تصویر JPG، PNG، WebP یا GIF قابل بارگذاری است."),
  });
  useEffect(() => () => pending.forEach(item => URL.revokeObjectURL(item.preview)), [pending]);

  async function remove(id: string) {
    if (!window.confirm("این تصویر از گالری محصول حذف شود؟")) return;
    setBusy(true);
    try { await api(`/admin/media/${id}`, { method: "DELETE" }); await refresh(); setMessage("رسانه حذف شد."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "حذف رسانه انجام نشد."); }
    finally { setBusy(false); }
  }

  async function setPrimary(id: string) {
    setBusy(true);
    try { await api(`/admin/media/${id}/primary`, { method: "PATCH" }); await refresh(); setMessage("تصویر اصلی تغییر کرد."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "تغییر تصویر اصلی انجام نشد."); }
    finally { setBusy(false); }
  }

  async function updateMedia(item: Media, alt: string) {
    setBusy(true);
    try {
      await api(`/admin/media/${item.id}`, { method: "PATCH", body: JSON.stringify({ alt, position: item.position }) });
      await refresh(); setMessage("توضیح تصویر ذخیره شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیرهٔ توضیح تصویر انجام نشد."); }
    finally { setBusy(false); }
  }

  async function moveMedia(index: number, step: -1 | 1) {
    const target = index + step;
    if (target < 0 || target >= ordered.length) return;
    const moved = [...ordered];
    [moved[index], moved[target]] = [moved[target], moved[index]];
    setBusy(true);
    try {
      await api(`/admin/products/${productId}/media/order`, { method: "PUT", body: JSON.stringify({ media_ids: moved.map(item => item.id) }) });
      await refresh(); setMessage("ترتیب گالری ذخیره شد.");
    } catch (error) { await refresh(); setMessage(error instanceof Error ? error.message : "تغییر ترتیب گالری انجام نشد."); }
    finally { setBusy(false); }
  }

  async function dropMedia(targetId: string) {
    const sourceIndex = ordered.findIndex(item => item.id === draggedId);
    const targetIndex = ordered.findIndex(item => item.id === targetId);
    setDraggedId(""); setDragOverId("");
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    const moved = [...ordered];
    const [source] = moved.splice(sourceIndex, 1);
    moved.splice(targetIndex, 0, source);
    setBusy(true); setMessage("در حال ذخیره ترتیب جدید گالری…");
    try {
      await api(`/admin/products/${productId}/media/order`, { method: "PUT", body: JSON.stringify({ media_ids: moved.map(item => item.id) }) });
      await refresh(); setMessage("ترتیب جدید گالری ذخیره شد.");
    } catch (error) { await refresh(); setMessage(error instanceof Error ? error.message : "ذخیره ترتیب جدید انجام نشد."); }
    finally { setBusy(false); }
  }

  async function addByURL(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    try {
      await api(`/admin/products/${productId}/media`, { method: "POST", body: JSON.stringify({
        kind: data.get("kind"), url: data.get("url"), alt: data.get("alt"), mime_type: "",
        variant_id: data.get("variant_id") || "", position: Math.max(-1, ...items.map(item => item.position)) + 1,
        is_primary: false,
      }) });
      form.reset(); await refresh(); setMessage("رسانه به محصول اضافه شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "افزودن رسانه انجام نشد."); }
    finally { setBusy(false); }
  }

  return <section id="admin-product-media" className="admin-subsection admin-gallery-editor" aria-busy={busy}>
    <div className="admin-section-title"><div><p>تصاویر محصول</p><h3>گالری محصول</h3></div><span>{images.length.toLocaleString("fa-IR")} تصویر</span></div>
    <p>چند عکس را یک‌جا انتخاب کنید. اگر محصول هنوز تصویر اصلی ندارد، اولین عکس به‌عنوان تصویر اصلی انتخاب می‌شود.</p>
    <div {...dropzone.getRootProps()} className="admin-gallery-drop" data-dragging={dropzone.isDragActive} data-disabled={busy}><input {...dropzone.getInputProps()} aria-label="انتخاب تصاویر محصول"/>{busy ? <LoaderCircle className="admin-spin"/> : <UploadCloud/>}<strong>{dropzone.isDragActive ? "تصاویر را همین‌جا رها کنید" : "تصاویر را بکشید و اینجا رها کنید"}</strong><span>یا برای انتخاب چند فایل کلیک کنید · JPG، PNG، WebP و GIF</span></div>
    {pending.length > 0 && <div className="admin-upload-queue">{pending.map(item => <article key={`${item.file.name}-${item.file.lastModified}`}><img src={item.preview} alt="پیش‌نمایش فایل انتخابی"/><div><b>{item.file.name}</b><small>{(item.file.size / 1024 / 1024).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} مگابایت</small></div><LoaderCircle className="admin-spin"/></article>)}</div>}
    <p role="status" aria-live="polite">{message}</p>
    {ordered.length > 0 && <><div className="admin-gallery-order-hint"><GripVertical/><span>تصویر اول بیشترین اهمیت را دارد. کارت‌ها را برای تغییر ترتیب بکشید.</span></div><div className="admin-media-list">{ordered.map((item, index) => <article key={item.id} className={item.is_primary?"is-primary":""} draggable={!busy} data-dragging={draggedId === item.id} data-drag-over={dragOverId === item.id} onDragStart={event => { setDraggedId(item.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }} onDragEnter={() => draggedId && draggedId !== item.id && setDragOverId(item.id)} onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={event => { event.preventDefault(); void dropMedia(item.id); }} onDragEnd={() => { setDraggedId(""); setDragOverId(""); }}>
      <div className="admin-media-card-top"><span className="admin-media-position"><GripVertical/>{(index + 1).toLocaleString("fa-IR")}</span>{item.is_primary?<strong><Star/> تصویر اصلی</strong>:<small>{item.variant_id?"تصویر تنوع":"تصویر گالری"}</small>}</div>
      <div className="admin-media-preview">{item.kind === "image" ? <img src={item.url} alt={item.alt || "تصویر محصول"} draggable={false}/> : <div className="media-file">{item.kind === "video" ? <ImageIcon/> : <FileText/>}<span>{item.kind === "video" ? "ویدئو" : "سند"}</span></div>}</div>
      <div className="admin-media-caption"><b>{item.alt||"بدون توضیح تصویر"}</b><small>{item.mime_type||item.kind}</small></div>
      <div className="admin-media-quick-actions"><button type="button" disabled={busy || index === 0} onClick={() => void moveMedia(index, -1)} aria-label="انتقال به جایگاه قبل"><ArrowUp/></button><button type="button" disabled={busy || index === ordered.length - 1} onClick={() => void moveMedia(index, 1)} aria-label="انتقال به جایگاه بعد"><ArrowDown/></button>{item.kind === "image" && !item.variant_id && !item.is_primary && <button type="button" className="make-primary" disabled={busy} onClick={() => void setPrimary(item.id)}><Star/><span>انتخاب اصلی</span></button>}<button type="button" className="danger" disabled={busy} onClick={() => void remove(item.id)} aria-label="حذف تصویر"><Trash2/></button></div>
      <details className="admin-media-edit"><summary><Pencil/> ویرایش توضیح</summary><form onSubmit={event => { event.preventDefault(); void updateMedia(item, String(new FormData(event.currentTarget).get("alt") || "")); }}><label>متن جایگزین تصویر<input name="alt" defaultValue={item.alt} placeholder="مثلاً نمای روبه‌روی محصول" /></label><small>این متن برای دسترس‌پذیری و سئوی تصویر استفاده می‌شود.</small><button type="submit" disabled={busy}>ذخیره توضیح</button></form></details>
    </article>)}</div></>}
    <details className="admin-gallery-more"><summary>افزودن ویدئو یا سند با نشانی فایل</summary>
      <form className="admin-media-form" onSubmit={addByURL}>
        <label>نوع رسانه<select name="kind" defaultValue="video"><option value="video">ویدئو</option><option value="document">سند</option></select></label>
        <label>نشانی فایل<input name="url" dir="ltr" type="url" placeholder="https://..." required /></label>
        <label>توضیح رسانه<input name="alt" placeholder="توضیح کوتاه" /></label>
        <label>وابسته به تنوع<select name="variant_id" defaultValue=""><option value="">کل محصول</option>{variants.map(item => <option value={item.id} key={item.id}>{item.title} — {item.sku}</option>)}</select></label>
        <button disabled={busy}>افزودن رسانه</button>
      </form>
    </details>
  </section>;
}
