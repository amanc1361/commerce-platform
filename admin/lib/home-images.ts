import type { Category } from "./types";
export const storeMark = "/assets/commerce-mark.svg";
export const defaultEnamad = { id: "", code: "" };
export function defaultHomeImages(_blue: boolean) {
  return { gallery_image_url: "", guide_image_url: "", logo_url: storeMark };
}
export function homeCategoryImage(category: Pick<Category, "slug" | "image" | "imageSource">) {
  return { image: category.image || "", source: category.image ? "تصویر دسته" : "بدون تصویر" };
}
