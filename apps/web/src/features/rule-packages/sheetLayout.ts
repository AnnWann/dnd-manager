import type { SheetBlock } from "./model.ts";

export const widthSpans = {
  full: 12,
  half: 6,
  third: 4,
  twoThirds: 8,
} as const;

/** Keep legacy automatic placement, but explicit widths always use twelve cells. */
export function blockGridSpan(block: SheetBlock, parentColumns = 12) {
  if (block.span !== undefined) return block.span;
  const cells = Math.max(
    1,
    Math.round((parentColumns * widthSpans[block.width]) / 12),
  );
  return Math.min(12, (cells / parentColumns) * 12);
}

export function widthPercentToSpan(percent: number) {
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100)
    throw new Error("Use uma largura maior que zero e até 100%.");
  return Math.max(1, Math.min(12, Math.round((percent * 12) / 100)));
}
