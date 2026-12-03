import type { MouseEvent, ReactNode } from "react";

/** Presentation only: training labels, values and transitions belong to the host. */
export function CharacterCheckRow({
  label,
  bonus,
  training,
  trained,
  onRoll,
  onTrainingChange,
  marker,
  hint,
}: {
  label: string;
  bonus: string;
  training?: string;
  trained?: boolean;
  onRoll: (event: MouseEvent<HTMLButtonElement>) => void;
  onTrainingChange?: () => void;
  marker?: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-bg-subtle px-2 py-1.5">
      {onTrainingChange ? (
        <button
          type="button"
          aria-label={`Alterar treinamento de ${label}: ${training}`}
          onClick={onTrainingChange}
          title={training}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border text-sm ${trained ? "border-accentBorder bg-accentBg text-accent" : "border-border text-textMuted"}`}
        >
          <span aria-hidden="true">{trained ? "●" : "○"}</span>
        </button>
      ) : (
        (marker ??
        (training ? (
          <span
            aria-hidden="true"
            className={
              trained ? "shrink-0 text-accent" : "shrink-0 text-textMuted"
            }
          >
            {trained ? "●" : "○"}
          </span>
        ) : null))
      )}
      <button
        type="button"
        title={hint}
        aria-label={`Rolar ${label}: ${bonus}`}
        onClick={onRoll}
        className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-accentBg focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-textH">
            {label}
          </span>
          {training && (
            <span className="block text-[10px] text-textMuted">{training}</span>
          )}
        </span>
        <strong className="shrink-0 text-sm tabular-nums text-textH">
          {bonus}
        </strong>
      </button>
    </div>
  );
}
