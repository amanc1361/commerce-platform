export function publicMediaUrl(value: string): string {
  const source = value.trim();
  if (!source) return "";
  try {
    const parsed = new URL(source);
    if (parsed.pathname.startsWith("/media/")) return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    // Relative paths already use the public frontend origin.
  }
  return source;
}
