"use client";

import { useEffect, useState } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Bold, Eraser, Eye, Heading2, Italic, List, ListOrdered, Pilcrow, Redo2, Undo2 } from "lucide-react";
import { decodeDescriptionBlocks, descriptionBlocksFromLegacy, encodeDescriptionBlocks, type DescriptionBlock, type DescriptionSpan } from "@/lib/product-description";

function spanHTML(span: DescriptionSpan) { const text = escapeHTML(span.text); return span.bold && span.italic ? `<strong><em>${text}</em></strong>` : span.bold ? `<strong>${text}</strong>` : span.italic ? `<em>${text}</em>` : text; }
function blocksToHTML(blocks: DescriptionBlock[]) {
  return blocks.map(block => block.type === "heading" ? `<h2>${block.spans?.map(spanHTML).join("") || escapeHTML(block.text)}</h2>` : block.type === "bullets" ? `<${block.ordered ? "ol" : "ul"}>${block.items.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</${block.ordered ? "ol" : "ul"}>` : `<p>${block.spans?.map(spanHTML).join("") || escapeHTML(block.text)}</p>`).join("");
}
function escapeHTML(value: string) { return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] || character); }
function nodeText(node: JSONContent): string { return node.text || (node.content || []).map(nodeText).join(""); }
function nodeSpans(node: JSONContent): DescriptionSpan[] { return (node.content || []).flatMap(part => part.text ? [{ text: part.text, bold: part.marks?.some(mark => mark.type === "bold") || undefined, italic: part.marks?.some(mark => mark.type === "italic") || undefined }] : nodeSpans(part)); }

export function AdminDescriptionEditor({ initial = "", form, onChange }: { initial?: string; form?: string; onChange?: (value: string) => void }) {
  const legacyBlocks = decodeDescriptionBlocks(initial) ?? descriptionBlocksFromLegacy(initial);
  const initialText = legacyBlocks.map(block => block.type === "bullets" ? block.items.join(" ") : block.text).join(" ").trim();
  const [value, setValue] = useState(() => encodeDescriptionBlocks(legacyBlocks));
  const [preview, setPreview] = useState(false);
  const [stats, setStats] = useState(() => ({ characters: initialText.length, words: initialText ? initialText.split(/\s+/u).length : 0 }));
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit, Placeholder.configure({ placeholder: "توضیحات محصول را اینجا بنویسید…" })],
    content: blocksToHTML(legacyBlocks),
    editorProps: { attributes: { class: "admin-richtext-surface", dir: "rtl", "aria-label": "توضیحات کامل محصول" } },
    onUpdate: ({ editor: current }) => {
      const json = current.getJSON();
      const blocks = (json.content || []).flatMap<DescriptionBlock>((node, index) => {
        const id = `editor-${index}`;
        const text = nodeText(node);
        if (node.type === "heading") return [{ id, type: "heading" as const, text, spans: nodeSpans(node) }];
        if (node.type === "bulletList" || node.type === "orderedList") return [{ id, type: "bullets" as const, items: (node.content || []).map(nodeText), ordered: node.type === "orderedList" || undefined }];
        if (node.type === "paragraph") return [{ id, type: "paragraph" as const, text, spans: nodeSpans(node) }];
        return [];
      });
      const nextValue = encodeDescriptionBlocks(blocks.length ? blocks : [{ id: "empty", type: "paragraph", text: "" }]);
      setValue(nextValue);
      onChange?.(nextValue);
      const text = current.getText().trim();
      setStats({ characters: text.length, words: text ? text.split(/\s+/u).length : 0 });
    },
  });
  useEffect(() => () => editor?.destroy(), [editor]);
  const blocks = decodeDescriptionBlocks(value) || [];

  return <div className="admin-description-editor wide">
    <input type="hidden" form={form} name="description" value={value}/>
    <div className="admin-description-heading"><div><b>توضیحات</b><small>محتوا به‌شکل امن و ساخت‌یافته ذخیره می‌شود؛ نیازی به HTML نیست.</small></div><button type="button" className="secondary" onClick={() => setPreview(current => !current)}><Eye size={16}/>{preview ? "ادامه ویرایش" : "پیش‌نمایش"}</button></div>
    {preview ? <div className="admin-description-preview description-blocks">{blocks.map(block => block.type === "heading" ? <h3 key={block.id}>{renderSpans(block.spans, block.text)}</h3> : block.type === "bullets" ? block.ordered ? <ol key={block.id}>{block.items.filter(Boolean).map((item, index) => <li key={index}>{item}</li>)}</ol> : <ul key={block.id}>{block.items.filter(Boolean).map((item, index) => <li key={index}>{item}</li>)}</ul> : <p key={block.id}>{renderSpans(block.spans, block.text)}</p>)}</div> : <div className="admin-richtext">
      <div className="admin-richtext-toolbar" role="toolbar" aria-label="ابزارهای قالب‌بندی">
        <button type="button" title="واگرد" disabled={!editor?.can().undo()} onClick={() => editor?.chain().focus().undo().run()}><Undo2/></button><button type="button" title="از نو" disabled={!editor?.can().redo()} onClick={() => editor?.chain().focus().redo().run()}><Redo2/></button><span/>
        <button type="button" data-active={editor?.isActive("paragraph")} title="متن" onClick={() => editor?.chain().focus().setParagraph().run()}><Pilcrow/></button><button type="button" data-active={editor?.isActive("heading", { level: 2 })} title="عنوان" onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2/></button><button type="button" data-active={editor?.isActive("bold")} title="ضخیم" onClick={() => editor?.chain().focus().toggleBold().run()}><Bold/></button><button type="button" data-active={editor?.isActive("italic")} title="مورب" onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic/></button><button type="button" data-active={editor?.isActive("bulletList")} title="فهرست ساده" onClick={() => editor?.chain().focus().toggleBulletList().run()}><List/></button><button type="button" data-active={editor?.isActive("orderedList")} title="فهرست شماره‌دار" onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered/></button><span/><button type="button" title="پاک‌کردن قالب‌بندی" onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}><Eraser/></button>
      </div><EditorContent editor={editor}/><div className="admin-richtext-status"><span>{stats.words.toLocaleString("fa-IR")} واژه</span><span>{stats.characters.toLocaleString("fa-IR")} نویسه</span><small>برای عنوان‌بندی و فهرست‌ها از نوار ابزار استفاده کنید؛ HTML لازم نیست.</small></div>
    </div>}
  </div>;
}

function renderSpans(spans: DescriptionSpan[] | undefined, fallback: string) { return spans?.length ? spans.map((span, index) => span.bold ? <strong key={index}>{span.italic ? <em>{span.text}</em> : span.text}</strong> : span.italic ? <em key={index}>{span.text}</em> : <span key={index}>{span.text}</span>) : fallback; }
