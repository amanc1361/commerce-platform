"use client";

import { useState } from "react";
import { structureProductDescription } from "@/lib/product-description";

export function AdminDescriptionEditor({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  const [heading, setHeading] = useState("");
  const [preview, setPreview] = useState(false);
  const structured = structureProductDescription(value);

  function addSection() {
    const title = heading.trim();
    if (!title) return;
    const number = Math.max(0, ...structured.sections.map(section => section.number)) + 1;
    setValue(current => `${current.trim()}${current.trim() ? "\n\n" : ""}${number}. ${title}: `);
    setHeading("");
  }

  return <div className="admin-description-editor wide">
    <label>توضیحات کامل محصول
      <textarea name="description" rows={10} value={value} onChange={event => setValue(event.target.value)} placeholder="معرفی محصول را بنویسید. برای بخش‌های جداگانه از افزودن بخش استفاده کنید." />
    </label>
    <div className="admin-description-tools">
      <input value={heading} onChange={event => setHeading(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addSection(); } }} placeholder="عنوان بخش، مانند طراحی و کیفیت ساخت" aria-label="عنوان بخش جدید" />
      <button type="button" className="secondary" onClick={addSection} disabled={!heading.trim()}>افزودن بخش</button>
      <button type="button" className="secondary" onClick={() => setPreview(current => !current)} aria-expanded={preview}>{preview ? "بستن پیش‌نمایش" : "پیش‌نمایش توضیحات"}</button>
    </div>
    <small>متن هر بخش را پس از عنوان آن بنویسید. بخش‌ها در صفحهٔ محصول با همین ترتیب نمایش داده می‌شوند.</small>
    {preview && <div className="admin-description-preview">
      {structured.introduction.map((paragraph, index) => <p key={`intro-${index}`}>{paragraph}</p>)}
      {structured.sections.map(section => <section key={section.number}><h4>{section.title}</h4>{section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</section>)}
      {structured.paragraphs.map((paragraph, index) => <p key={`body-${index}`}>{paragraph}</p>)}
      {!value.trim() && <p>هنوز توضیحی وارد نشده است.</p>}
    </div>}
  </div>;
}
