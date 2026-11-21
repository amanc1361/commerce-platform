import type { CSSProperties } from "react";

export const paletteFields = [
  ["cream-light", "پس‌زمینه روشن و متن روی رنگ تیره"],
  ["olive-dark", "منو و بخش‌های تیره"],
  ["olive-strong", "دکمه اصلی"],
  ["olive-medium", "تأکید و کنترل‌ها"],
  ["cream-warm", "سطح کارت‌ها"],
  ["brown-dark", "متن و سایه"],
  ["olive-earth", "پنل، حاشیه و اسکرول"],
  ["announcement", "پس‌زمینه نوار بالای سایت"],
  ["navigation", "پس‌زمینه منوی اصلی"],
  ["selected-border", "حاشیه کارت انتخاب‌شده"],
  ["controls", "جست‌وجو و دکمه‌های فلش"],
  ["showcase-panel", "پنل پشت کارت‌ها"],
] as const;

export const palettePresets = [
  { name: "زیتونی گرم", colors: ["#F6E6CD", "#494F1F", "#485110", "#6B6A27", "#F2E1C7", "#443425", "#857D4F"] },
  { name: "آبی اقیانوسی", colors: ["#F1F8FF", "#173557", "#164B80", "#265E8B", "#DCEBFA", "#182D43", "#5B7D9B"] },
  { name: "سبز جنگلی", colors: ["#F3F8EF", "#203B31", "#225942", "#39694F", "#E1EFE3", "#233A2C", "#658673"] },
  { name: "بنفش", colors: ["#F8F2FF", "#392657", "#54378A", "#68478C", "#EDE1FA", "#352640", "#8B719F"] },
  { name: "زرشکی", colors: ["#FFF3F2", "#542431", "#762137", "#873B50", "#F8E1E4", "#422630", "#A26773"] },
  { name: "خاکستری گرافیتی", colors: ["#F7F8FA", "#272E37", "#363F4B", "#4D5968", "#E8EBEF", "#282E37", "#727E8C"] },
  { name: "کهربایی", colors: ["#FFF6DE", "#543707", "#754607", "#805319", "#F9E9BE", "#443016", "#9C793F"] },
  { name: "فیروزه‌ای", colors: ["#EEFAF8", "#133D3E", "#145354", "#276B68", "#D8EFEC", "#1D3738", "#5D8D88"] },
  { name: "آجری", colors: ["#FFF4EB", "#58312A", "#773628", "#8B4835", "#F5E0D3", "#472F29", "#A47160"] },
  { name: "صورتی چرک", colors: ["#FFF4FA", "#4E2B42", "#713954", "#824364", "#F7E4EF", "#442F3B", "#9F7288"] },
  { name: "سفید گرم، سبز و نارنجی", colors: ["#F8F8F6", "#131217", "#0D4D3F", "#FB7B03", "#F9F5EF", "#1A191E", "#F4F2EE", "#131217", "#F8F8F6", "#FDAD10", "#E6EEE9", "#F4F2EE"] },
  { name: "شیری، کاج و مسی", colors: ["#FCFAF5", "#22231F", "#204B3A", "#C45B23", "#F9F1E7", "#25231F", "#DAD2C7", "#22231F", "#FCFAF5", "#D78737", "#E7EEE6", "#F1ECE4"] },
  { name: "صدفی، سرمه‌ای و مرجانی", colors: ["#FAFAF8", "#171E29", "#234663", "#C95237", "#F7F3EE", "#21232A", "#D5DADF", "#171E29", "#FAFAF8", "#E68B67", "#E7EFF3", "#EFF1F0"] },
  { name: "استخوانی، یشمی و خردلی", colors: ["#FBFAF4", "#20251C", "#34513D", "#A36208", "#F8F2DD", "#28271D", "#D9D3AE", "#20251C", "#FBFAF4", "#D7A72C", "#E8EFE0", "#F0EEE3"] },
  { name: "ماسه‌ای، نفتی و آجری", colors: ["#FAF8F3", "#222422", "#25484D", "#AF4D32", "#F6EEE4", "#292522", "#D8CCC3", "#222422", "#FAF8F3", "#D58A67", "#E4EEEB", "#F1EBE5"] },
  { name: "مرواریدی، آلویی و کهربایی", colors: ["#FAF8F7", "#241D29", "#573B55", "#B45A13", "#F7EEED", "#2A2029", "#D9CDD5", "#241D29", "#FAF8F7", "#E5A348", "#EEE7EF", "#F0E9ED"] },
];

export function validPalette(value: unknown): value is string[] {
  return Array.isArray(value) && (value.length === 7 || value.length === paletteFields.length) &&
    value.every(color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color));
}

export function paletteStyle(colors: string[]): CSSProperties {
  const variables = Object.fromEntries(colors.map((color, index) =>
    [`--palette-${paletteFields[index][0]}`, color],
  ));
  if (colors.length === paletteFields.length) {
    variables["--palette-navigation-text"] = contrastText(colors[8], colors[0], colors[5]);
    variables["--palette-announcement-text"] = contrastText(colors[7], colors[0], colors[5]);
  }
  return variables as CSSProperties;
}

export function editablePalette(colors: string[]) {
  if (colors.length === paletteFields.length) return [...colors];
  return [...colors, colors[0], colors[1], colors[3], colors[4], colors[6]];
}

function luminance(color: string) {
  const channels = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastText(background: string, light: string, dark: string) {
  const base = luminance(background);
  const contrast = (color: string) => {
    const level = luminance(color);
    return (Math.max(base, level) + 0.05) / (Math.min(base, level) + 0.05);
  };
  return contrast(light) >= contrast(dark) ? light : dark;
}
