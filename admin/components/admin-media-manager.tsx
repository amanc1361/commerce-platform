"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import { EditorialImagePicker } from "./editorial-image-picker";
import { FormEvent, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ArrowDown, ArrowUp, FileText, GripVertical, ImageIcon, Link2, LoaderCircle, Star, Trash2, UploadCloud } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { api } from "@/lib/api";
import type { UploadedMedia } from "@/lib/admin-media";

type Media = { id: string; variant_id: string; option_id: string; kind: "image" | "video" | "document"; url: string; alt: string; mime_type: string; position: number; is_primary: boolean };
type Variant = { id: string; title: string; sku: string; options: Record<string,string> };
type Attribute = {id:string;name:string;options:{id:string;label:string}[]};
type Binding = {variant_id:string;option_id:string};

type DraftMedia = Media & { file?: File; preview?: string; uploaded?: UploadedMedia };
export type MediaEditorHandle = { save: () => Promise<void>; discard: () => void; hasPrimary: () => boolean };

export function AdminMediaManager({ productId, items, variants, attributes, editorRef, onDirtyChange, disabled = false }: { productId: string; items: Media[]; variants: Variant[]; attributes:Attribute[]; editorRef?: Ref<MediaEditorHandle>; onDirtyChange?: (dirty: boolean) => void; disabled?: boolean }) {
  const [saving, setSaving] = useState(false);
  const busy = saving || disabled;
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<DraftMedia[] | null>(null);
  const [baseline, setBaseline] = useState<Media[] | null>(null);
  const previews = useRef(new Set<string>());
  const savingRef = useRef(false);
  const [draggedId, setDraggedId] = useState("");
  const [dragOverId, setDragOverId] = useState("");
  const [uploadBinding,setUploadBinding]=useState("");
  const ordered = [...(draft ?? items)].sort((a, b) => a.position - b.position);
  const images = ordered.filter(item => item.kind === "image");
  useEffect(() => { onDirtyChange?.(draft !== null); }, [draft, onDirtyChange]);
  useEffect(() => () => previews.current.forEach(url => URL.revokeObjectURL(url)), []);
  function discard() {
    previews.current.forEach(url => URL.revokeObjectURL(url)); previews.current.clear();
    setDraft(null); setBaseline(null); setMessage(""); onDirtyChange?.(false);
  }
  function stage(next: DraftMedia[]) {
    if (busy) return;
    if (next.length > 100) { setMessage("حداکثر ۱۰۰ رسانه برای هر محصول قابل ثبت است."); return; }
    if (baseline === null) setBaseline(items.map(item => ({ ...item })));
    // Selecting a primary is explicit; if it is removed, choose the next public image.
    if (!next.some(item => item.is_primary)) {
      const first = next.find(item => item.kind === "image" && !item.variant_id && !item.option_id);
      if (first) next = next.map(item => ({ ...item, is_primary: item.id === first.id }));
    }
    setDraft(next.map((item, position) => ({ ...item, position })));
    setMessage("تغییرات تصاویر هنوز ذخیره نشده‌اند؛ از نوار بالای صفحه ذخیره کنید.");
  }
  async function save() {
    if (draft === null) return;
    if (savingRef.current) throw new Error("ذخیره تصاویر در حال انجام است.");
    savingRef.current = true; setSaving(true);
    const pending = draft.map(item => ({ ...item }));
    try {
      for (const [index, item] of pending.entries()) {
        if (item.file && !item.uploaded) {
          setMessage(`در حال بارگذاری تصویر ${(index + 1).toLocaleString("fa-IR")}…`);
          const body = new FormData(); body.set("file", item.file);
          item.uploaded = await api<UploadedMedia>("/admin/media", { method: "POST", body });
          // Retain successful uploads if a later file fails; retry won't duplicate them.
          setDraft(pending.map(value => ({ ...value })));
        }
      }
      const payload = pending.map(item => ({ id: item.id.startsWith("pending-") ? "" : item.id, variant_id: item.variant_id, option_id: item.option_id, kind: item.kind, url: item.uploaded?.url ?? item.url, alt: item.alt, mime_type: item.uploaded?.mime_type ?? item.mime_type, position: item.position, is_primary: item.is_primary }));
      await api(`/admin/products/${productId}/media`, { method: "PUT", body: JSON.stringify({ base: baseline ?? items, items: payload }) });
      discard();
      setMessage("تغییرات تصاویر ذخیره شد.");
    } catch (error) {
      setDraft(pending); setMessage(error instanceof Error ? error.message : "ذخیره تصاویر انجام نشد؛ تغییرات حفظ شده است."); throw error;
    } finally { savingRef.current = false; setSaving(false); }
  }
  useImperativeHandle(editorRef, () => ({ save, discard, hasPrimary: () => ordered.some(item => item.kind === "image" && item.is_primary) }));
  const usedOptionIDs=new Set(variants.flatMap(variant=>Object.values(variant.options||{})));
  const bindingGroups=attributes.map(attribute=>({...attribute,options:attribute.options.filter(option=>usedOptionIDs.has(option.id))})).filter(attribute=>attribute.options.length);
  const parseBinding=(value:string):Binding=>value.startsWith("option:")?{option_id:value.slice(7),variant_id:""}:value.startsWith("variant:")?{option_id:"",variant_id:value.slice(8)}:{option_id:"",variant_id:""};
  const bindingValue=(item:Media)=>item.option_id?`option:${item.option_id}`:item.variant_id?`variant:${item.variant_id}`:"";
  const bindingLabel=(item:Media)=>{const option=bindingGroups.flatMap(group=>group.options.map(value=>({group:group.name,...value}))).find(value=>value.id===item.option_id);if(option)return `${option.group}: ${option.label}`;const variant=variants.find(value=>value.id===item.variant_id);return variant?`ترکیب: ${variant.title}`:"همهٔ حالت‌ها"};

  function upload(files: FileList | File[]) {
    if (busy) return;
    const selected = Array.from(files);
    if (!selected.length) return;
    const invalid = selected.find(file => !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 25 * 1024 * 1024);
    if (invalid) { setMessage(`فایل «${invalid.name}» معتبر نیست؛ تصویر JPG، PNG، WebP یا GIF تا ۲۵ مگابایت انتخاب کنید.`); return; }
    const added = selected.map(file => {
      const preview = URL.createObjectURL(file); previews.current.add(preview);
      return { id: `pending-${crypto.randomUUID()}`, ...parseBinding(uploadBinding), kind: "image" as const, url: preview, alt: file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "), mime_type: file.type, position: 0, is_primary: false, file, preview };
    });
    stage([...ordered, ...added]);
  }
  const dropzone = useDropzone({
    accept: { "image/jpeg": [".jpg", ".jpeg"], "image/png": [".png"], "image/webp": [".webp"], "image/gif": [".gif"] },
    disabled: busy, onDropAccepted: upload,
    onDropRejected: () => setMessage("فقط تصویر JPG، PNG، WebP یا GIF قابل انتخاب است."),
  });
  function remove(id: string) { if (!busy && window.confirm("این تصویر از گالری حذف شود؟ حذف با ذخیره بالای صفحه ثبت می‌شود.")) stage(ordered.filter(item => item.id !== id)); }
  function setPrimary(id: string) { stage(ordered.map(item => ({ ...item, is_primary: item.id === id }))); }
  function updateMedia(item: Media, alt: string, binding = bindingValue(item)) { stage(ordered.map(value => value.id === item.id ? { ...value, alt, ...parseBinding(binding) } : value)); }
  function moveMedia(index: number, step: -1 | 1) {
    const target = index + step; if (target < 0 || target >= ordered.length) return;
    const moved = [...ordered]; [moved[index], moved[target]] = [moved[target], moved[index]]; stage(moved);
  }
  function dropMedia(targetId: string) {
    const sourceIndex = ordered.findIndex(item => item.id === draggedId); const targetIndex = ordered.findIndex(item => item.id === targetId);
    setDraggedId(""); setDragOverId(""); if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    const moved = [...ordered]; const [source] = moved.splice(sourceIndex, 1); moved.splice(targetIndex, 0, source); stage(moved);
  }
  function addByURL(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    stage([...ordered, { id: `pending-${crypto.randomUUID()}`, kind: String(data.get("kind")) as Media["kind"], url: String(data.get("url")), alt: String(data.get("alt") || ""), mime_type: "", ...parseBinding(String(data.get("binding") || "")), position: ordered.length, is_primary: false }]); form.reset();
  }
  function addLibraryImage(url: string) { stage([...ordered, { id: `pending-${crypto.randomUUID()}`, kind: "image", url, alt: "", mime_type: "", ...parseBinding(uploadBinding), position: ordered.length, is_primary: false }]); }

  return <section id="admin-product-media" className="admin-subsection admin-gallery-editor" aria-busy={busy}>
    <AdminDraftRecovery id={`product-media:${productId}`} label="تصاویر محصول" value={draft} baseline={items} dirty={draft!==null} busy={busy} restore={v=>{if(!v)return;discard();setBaseline(items.map(item=>({...item})));setDraft(v.map(item=>{const preview=item.file?URL.createObjectURL(item.file):undefined;if(preview)previews.current.add(preview);return {...item,preview}}))}}/>

    <div className="admin-section-title"><div><p>تصاویر محصول</p><h3>گالری محصول</h3></div><span>{images.length.toLocaleString("fa-IR")} تصویر</span></div>
    <p>چند عکس را یک‌جا انتخاب کنید؛ تا زدن ذخیره بالای صفحه، هیچ تغییری ثبت نمی‌شود. اگر محصول هنوز تصویر اصلی ندارد، اولین عکس به‌عنوان تصویر اصلی انتخاب می‌شود.</p>
    <label className="admin-media-upload-binding"><Link2/> تصاویر جدید برای <BindingSelect value={uploadBinding} onChange={event=>setUploadBinding(event.target.value)} groups={bindingGroups} variants={variants}/></label>
    <div {...dropzone.getRootProps()} className="admin-gallery-drop" data-dragging={dropzone.isDragActive} data-disabled={busy}><input {...dropzone.getInputProps()} aria-label="انتخاب تصاویر محصول"/>{busy ? <LoaderCircle className="admin-spin"/> : <UploadCloud/>}<strong>{dropzone.isDragActive ? "تصاویر را همین‌جا رها کنید" : "تصاویر را بکشید و اینجا رها کنید"}</strong><span>یا برای انتخاب چند فایل کلیک کنید · JPG، PNG، WebP و GIF</span></div>
    <EditorialImagePicker disabled={busy} onPick={url=>void addLibraryImage(url)}/>
    <p role="status" aria-live="polite">{message}</p>
    {ordered.length > 0 && <><div className="admin-gallery-order-hint"><GripVertical/><span>تصویر اول بیشترین اهمیت را دارد. کارت‌ها را برای تغییر ترتیب بکشید.</span></div><div className="admin-media-list">{ordered.map((item, index) => <article key={item.id} className={item.is_primary?"is-primary":""} draggable={!busy} data-dragging={draggedId === item.id} data-drag-over={dragOverId === item.id} onDragStart={event => { setDraggedId(item.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }} onDragEnter={() => draggedId && draggedId !== item.id && setDragOverId(item.id)} onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={event => { event.preventDefault(); void dropMedia(item.id); }} onDragEnd={() => { setDraggedId(""); setDragOverId(""); }}>
      <div className="admin-media-card-top"><span className="admin-media-position"><GripVertical/>{(index + 1).toLocaleString("fa-IR")}</span>{item.is_primary?<strong><Star/> تصویر اصلی</strong>:<small>{bindingLabel(item)}</small>}</div>
      <div className="admin-media-preview">{item.kind === "image" ? <img src={item.url} alt={item.alt || "تصویر محصول"} draggable={false}/> : <div className="media-file">{item.kind === "video" ? <ImageIcon/> : <FileText/>}<span>{item.kind === "video" ? "ویدئو" : "سند"}</span></div>}</div>
      <div className="admin-media-caption"><b>{item.alt||"بدون توضیح تصویر"}</b><small>{item.mime_type||item.kind}</small></div>
      <div className="admin-media-quick-actions"><button type="button" disabled={busy || index === 0} onClick={() => void moveMedia(index, -1)} aria-label="انتقال به جایگاه قبل"><ArrowUp/></button><button type="button" disabled={busy || index === ordered.length - 1} onClick={() => void moveMedia(index, 1)} aria-label="انتقال به جایگاه بعد"><ArrowDown/></button>{item.kind === "image" && !item.variant_id && !item.option_id && !item.is_primary && <button type="button" className="make-primary" disabled={busy} onClick={() => void setPrimary(item.id)}><Star/><span>انتخاب اصلی</span></button>}<button type="button" className="danger" disabled={busy} onClick={() => void remove(item.id)} aria-label="حذف تصویر"><Trash2/></button></div>
      <details className="admin-media-edit"><summary><Link2/> {bindingLabel(item)} · تغییر</summary><form onSubmit={event => { event.preventDefault();const data=new FormData(event.currentTarget);void updateMedia(item,String(data.get("alt")||""),String(data.get("binding")||"")); }}><label>نمایش تصویر برای<BindingSelect name="binding" value={bindingValue(item)} onChange={event => updateMedia(item, item.alt, event.target.value)} groups={bindingGroups} variants={variants} disabled={busy || item.is_primary}/></label><label>متن جایگزین تصویر<input name="alt" disabled={busy} value={item.alt} onChange={event => updateMedia(item, event.target.value)} placeholder="مثلاً نمای روبه‌روی محصول" /></label><small>{item.is_primary?"تصویر اصلی همیشه عمومی است. برای ارتباط اختصاصی، ابتدا تصویر اصلی دیگری انتخاب کنید.":"حالت عمومی همیشه در گالری قابل مشاهده است. ارتباط اختصاصی با انتخاب مشتری فعال می‌شود."}</small><small>تغییرات با دکمه ذخیره بالای صفحه ثبت می‌شوند.</small></form></details>
    </article>)}</div></>}
    <details className="admin-gallery-more"><summary>افزودن ویدئو یا سند با نشانی فایل</summary>
      <form className="admin-media-form" onSubmit={addByURL}>
        <label>نوع رسانه<select name="kind" defaultValue="video"><option value="video">ویدئو</option><option value="document">سند</option></select></label>
        <label>نشانی فایل<input name="url" dir="ltr" type="url" placeholder="https://..." required /></label>
        <label>توضیح رسانه<input name="alt" placeholder="توضیح کوتاه" /></label>
        <label>نمایش برای<BindingSelect name="binding" groups={bindingGroups} variants={variants}/></label>
        <button disabled={busy}>افزودن رسانه</button>
      </form>
    </details>
  </section>;
}

function BindingSelect({groups,variants,...props}:{groups:Attribute[];variants:Variant[]} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>,"children">){return <select {...props}><option value="">همهٔ حالت‌ها</option>{groups.map(group=><optgroup key={group.id} label={group.name}>{group.options.map(option=><option key={option.id} value={`option:${option.id}`}>{group.name}: {option.label}</option>)}</optgroup>)}{variants.length>1&&<optgroup label="ترکیب کامل">{variants.map(variant=><option key={variant.id} value={`variant:${variant.id}`}>{variant.title} — {variant.sku}</option>)}</optgroup>}</select>}
