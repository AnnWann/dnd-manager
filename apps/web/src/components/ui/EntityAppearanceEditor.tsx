import { useState, useRef } from "react"
import { EntityVisual, ENTITY_ICONS, normalizeEntityAppearance, type EntityAppearance, type EntityIcon } from "../../../../../packages/game-ui/src/GameEntityCard"
import { uploadImage } from "../../lib/uploadImage"

export function EntityAppearanceEditor({ value, onChange, fallback }: { value?: EntityAppearance; onChange: (value?: EntityAppearance) => void; fallback?: EntityIcon }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const latest = useRef(value)
  latest.current = value
  const patch = (next: Partial<EntityAppearance>) => onChange(normalizeEntityAppearance({ ...value, ...next }))
  async function upload(file: File) {
    setBusy(true); setError("")
    try {
      if (!["image/png","image/jpeg","image/webp","image/gif","image/avif"].includes(file.type)) throw new Error("Selecione PNG, JPEG, WebP, GIF ou AVIF.")
      const imageUrl = await uploadImage(file)
      onChange(normalizeEntityAppearance({ ...latest.current, imageUrl }))
    } catch (error) { setError(error instanceof Error ? error.message : "Falha ao enviar imagem.") }
    finally { setBusy(false) }
  }
  return <details className="rounded-lg border border-border bg-bg-subtle p-2">
    <summary className="cursor-pointer text-xs font-semibold text-textH">Aparência</summary>
    <div className="mt-2 grid gap-2">
      <div className="flex items-center gap-2"><EntityVisual appearance={value} fallback={fallback} /><button type="button" disabled={busy} className="text-xs text-accent" onClick={() => onChange(undefined)}>Restaurar padrão</button></div>
      <label className="grid gap-1 text-xs text-textMuted">Ícone
        <select className="rounded border border-border bg-bg p-2 text-textH" value={value?.icon ?? ""} onChange={e => patch({icon:e.target.value || undefined})}>
          <option value="">Automático</option>{Object.keys(ENTITY_ICONS).map(icon => <option key={icon} value={icon}>{icon}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs text-textMuted">Cor <input type="color" value={value?.iconColor ?? "#a78bfa"} onChange={e => patch({iconColor:e.target.value})} /></label>
      <label className="grid gap-1 text-xs text-textMuted">Imagem (até 2 MB; enviada ao armazenamento público)
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" disabled={busy} onChange={e => { const file=e.target.files?.[0]; if(file) void upload(file); e.target.value="" }} />
      </label>
      {value?.imageUrl && <button type="button" className="text-left text-xs text-accent" onClick={() => patch({imageUrl:undefined})}>Remover imagem</button>}
      {busy && <p className="text-xs text-textMuted">Enviando imagem…</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  </details>
}
