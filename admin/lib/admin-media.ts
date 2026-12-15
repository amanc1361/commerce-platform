import { api } from "@/lib/api";

export type UploadedMedia = { url: string; mime_type: string };

export async function uploadProductImage(productId: string, file: File, position: number, isPrimary: boolean, binding?: {variant_id:string;option_id:string}) {
  const form = new FormData();
  form.set("file", file);
  const uploaded = await api<UploadedMedia>("/admin/media", { method: "POST", body: form });
  await api(`/admin/products/${productId}/media`, {
    method: "POST",
    body: JSON.stringify({
      kind: "image",
      url: uploaded.url,
      alt: file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
      mime_type: uploaded.mime_type,
      position,
      is_primary: isPrimary,
      variant_id: binding?.variant_id || "",
      option_id: binding?.option_id || "",
    }),
  });
  return uploaded;
}

export async function uploadAdminImage(file: File, endpoint: "/admin/media" | "/admin/content/media") {
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || !file.size || file.size > 8 * 1024 * 1024)
    throw new Error("تصویر JPG، PNG، WebP یا GIF با حجم حداکثر ۸ مگابایت انتخاب کنید.");
  const body = new FormData();
  body.set("file", file);
  const uploaded = await api<UploadedMedia>(endpoint, { method: "POST", body });
  if (!uploaded.mime_type.startsWith("image/")) throw new Error("فایل انتخاب‌شده تصویر معتبر نیست.");
  return uploaded.url;
}
