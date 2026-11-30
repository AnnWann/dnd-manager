import { useState } from "react"

function load(key: string): string[] {
  try { const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [] } catch { return [] }
}
export function useEntityFavorites(characterId: string, category: string) {
  const key = "dnd-manager:favorites:" + characterId + ":" + category
  const [state, setState] = useState<{key:string;ids:string[]}>(() => ({key,ids:load(key)}))
  const ids = state.key === key ? state.ids : load(key)
  function toggle(id: string) {
    const next = ids.includes(id) ? ids.filter(value => value !== id) : [...ids,id]
    setState({key,ids:next})
    try { localStorage.setItem(key,JSON.stringify(next)) } catch { /* preference remains available in memory */ }
  }
  return {ids,toggle}
}
