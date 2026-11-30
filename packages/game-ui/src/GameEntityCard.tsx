import { useState, type ReactNode } from "react"
import { Axe, Backpack, BookOpen, Brain, Droplets, Eye, EyeOff, Flame, FlaskConical, Gem, Ghost, HeartPulse, Moon, Package, Shield, Sparkles, Sword, Swords, Wind, Zap, RefreshCw, Target, Footprints, Hand, Sun, Skull, WandSparkles, Hammer, Star } from "lucide-react"

export type EntityAppearance = { icon?: string; iconColor?: string; imageUrl?: string }
export const ENTITY_ICONS = { axe: Axe, backpack: Backpack, "book-open": BookOpen, brain: Brain, droplets: Droplets, eye: Eye, "eye-off": EyeOff, flame: Flame, "flask-conical": FlaskConical, gem: Gem, ghost: Ghost, "heart-pulse": HeartPulse, moon: Moon, package: Package, shield: Shield, sparkles: Sparkles, sword: Sword, swords: Swords, wind: Wind, zap: Zap, "refresh-cw": RefreshCw, target: Target, footprints: Footprints, hand: Hand, sun: Sun, skull: Skull, "wand-sparkles": WandSparkles, hammer: Hammer, star: Star }
export type EntityIcon = keyof typeof ENTITY_ICONS
export function spellIcon(school?: string): EntityIcon {
  const schools: Record<string, EntityIcon> = { abjuration:"shield", conjuration:"sparkles", divination:"eye", enchantment:"brain", evocation:"flame", illusion:"eye-off", necromancy:"ghost", transmutation:"refresh-cw" }
  return schools[school ?? ""] ?? "wand-sparkles"
}
export function itemIcon(kind?: string, slot?: string): EntityIcon {
  return slot === "weapon" ? "sword" : slot === "armor" || slot === "shield" ? "shield" : kind === "consumable" || kind === "supply" ? "flask-conical" : kind === "pack" ? "backpack" : kind === "scroll" ? "book-open" : "package"
}
export function normalizeEntityAppearance(value: unknown): EntityAppearance | undefined {
  if (!value || typeof value !== "object") return undefined
  const raw = value as Record<string, unknown>
  const icon = typeof raw.icon === "string" && Object.prototype.hasOwnProperty.call(ENTITY_ICONS, raw.icon) ? raw.icon : undefined
  const iconColor = typeof raw.iconColor === "string" && /^#[0-9a-f]{6}$/i.test(raw.iconColor) ? raw.iconColor : undefined
  const imageUrl = typeof raw.imageUrl === "string" && /^https:\/\//i.test(raw.imageUrl) && raw.imageUrl.length <= 2048 ? raw.imageUrl : undefined
  return icon || iconColor || imageUrl ? { icon, iconColor, imageUrl } : undefined
}
export function EntityVisual({ appearance, fallback = "sparkles" }: { appearance?: EntityAppearance; fallback?: EntityIcon }) {
  const safe = normalizeEntityAppearance(appearance)
  const [failed, setFailed] = useState<string>()
  const Icon = ENTITY_ICONS[(safe?.icon as EntityIcon) || fallback] ?? Sparkles
  return <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-accentBg" aria-hidden="true">
    {safe?.imageUrl && failed !== safe.imageUrl ? <img src={safe.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(safe.imageUrl)} className="h-full w-full object-cover" /> : <Icon className="h-4 w-4 text-accent" style={safe?.iconColor ? { color: safe.iconColor } : undefined} />}
  </span>
}
export function GameEntityCard({ name, appearance, fallback, children, onSelect }: { name: string; appearance?: EntityAppearance; fallback?: EntityIcon; children?: ReactNode; onSelect: () => void }) {
  return <button type="button" onClick={onSelect} className="flex min-h-12 min-w-0 items-center gap-2 rounded-lg border border-border bg-bg-subtle px-2 py-1.5 text-left hover:border-accentBorder hover:bg-accentBg focus-visible:ring-2 focus-visible:ring-accent">
    <EntityVisual appearance={appearance} fallback={fallback} />
    <span className="min-w-0 flex-1">
      <span className="block break-words text-xs font-semibold text-textH">{name}</span>
      {children}
    </span>
  </button>
}
