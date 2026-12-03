import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/** Presentation shared by the character's ability list and configurable package collections. */
export function EntityEntryRow({
  title,
  subtitle,
  visual,
  leading,
  trailing,
  onOpen,
  variant = "compact",
  metadata,
}: {
  title: string;
  subtitle?: ReactNode;
  visual?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  onOpen: () => void;
  variant?: "compact" | "divided";
  metadata?: ReactNode;
}) {
  if (variant === "divided")
    return (
      <article className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-bg px-3 py-2">
        {leading}
        {visual}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpen}
            className="break-words text-left text-sm font-semibold text-textH"
          >
            {title}
          </button>
          {subtitle && (
            <div className="break-words text-[10px] text-textMuted">
              {subtitle}
            </div>
          )}
        </div>
        <span className="shrink-0 text-xs text-textMuted" aria-hidden="true">
          —
        </span>
        <div className="shrink-0 whitespace-nowrap text-xs text-text">
          {metadata}
        </div>
        {trailing}
      </article>
    );
  return (
    <article className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-bg px-2 py-1.5">
      {leading}
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left hover:bg-accentBg"
      >
        {visual}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold text-textH">
            {title}
          </span>
          {subtitle && (
            <span className="block break-words text-[11px] text-textMuted">
              {subtitle}
            </span>
          )}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-textMuted" />
      </button>
      {trailing}
    </article>
  );
}
