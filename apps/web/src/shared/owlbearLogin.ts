const EXTENSION_ORIGINS = new Set([
  "https://dnd-manager-owlbear-annwanns-projects.vercel.app",
  "https://dnd-manager-seven.vercel.app",
])

/** A login continuation can only return to our fixed, first-party bridge. */
export function owlbearLoginContinuation(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/owlbear-connect.html?")) return null
  const url = new URL(value, "https://manager.invalid")
  if (url.origin !== "https://manager.invalid" || url.pathname !== "/owlbear-connect.html" || url.hash) return null
  if (!EXTENSION_ORIGINS.has(url.searchParams.get("origin") ?? "") || !/^[0-9a-f-]{36}$/.test(url.searchParams.get("nonce") ?? "")) return null
  return url.pathname + url.search
}
