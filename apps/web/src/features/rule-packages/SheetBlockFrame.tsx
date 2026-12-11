import {
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { GripVertical, MoveDiagonal2 } from "lucide-react";
import type { SheetBlock } from "./model";
import { flattenSheetBlocks, type SheetDropTarget } from "./sheetTree";
import { blockGridSpan } from "./sheetLayout";

export type BlockSize = Pick<SheetBlock, "span" | "minHeight">;
export type BlockDrag = {
  id: string;
  x: number;
  y: number;
  target?: SheetDropTarget;
};
type Interaction = {
  kind: "drag" | "resize";
  x: number;
  y: number;
  width: number;
  height: number;
  columns: number;
  step: number;
  moved: boolean;
  target?: SheetDropTarget;
  size?: BlockSize;
};
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
export const namedBlockSpan = (block: SheetBlock) =>
  block.span ?? { full: 12, half: 6, third: 4, twoThirds: 8 }[block.width];

/** Gestures only preview locally; the host saves once on pointer release. */
export function SheetBlockFrame({
  block,
  children,
  editing,
  selected,
  columns = 12,
  drag,
  onSelect,
  onDrag,
  onMove,
  onResize,
  equalWidth,
}: {
  block: SheetBlock;
  children: ReactNode;
  editing: boolean;
  selected: boolean;
  columns?: number;
  drag?: BlockDrag;
  onSelect?: (id: string) => void;
  onDrag: (drag?: BlockDrag) => void;
  onMove?: (id: string, target: SheetDropTarget) => void;
  onResize?: (id: string, size: BlockSize) => void;
  equalWidth?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction | undefined>(undefined);
  const [preview, setPreview] = useState<BlockSize>();
  const span = preview?.span ?? blockGridSpan(block, columns);
  const height = preview?.minHeight ?? block.minHeight;
  const hint =
    drag?.target?.targetId === block.id ? drag.target.placement : undefined;
  function begin(
    event: PointerEvent<HTMLButtonElement>,
    kind: Interaction["kind"],
  ) {
    if (event.button !== 0 || !frame.current) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = frame.current.getBoundingClientRect();
    const grid = frame.current.parentElement!;
    const css = getComputedStyle(grid);
    const count = 12;
    const gap = parseFloat(css.columnGap) || 0;
    interaction.current = {
      kind,
      x: event.clientX,
      y: event.clientY,
      width: rect.width,
      height: rect.height,
      columns: count,
      step: (grid.getBoundingClientRect().width + gap) / count,
      moved: false,
    };
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect?.(block.id);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = interaction.current;
    if (!current) return;
    event.stopPropagation();
    const dx = event.clientX - current.x,
      dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 4) return;
    current.moved = true;
    if (current.kind === "resize") {
      const grid = frame.current!.parentElement!;
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const cells = clamp(
        Math.round((current.width + dx + gap) / current.step),
        1,
        current.columns,
      );
      current.size = {
        span: equalWidth
          ? block.span
          : clamp(Math.round((cells / current.columns) * 12), 1, 12),
        minHeight: clamp(Math.round(current.height + dy), 24, 2000),
      };
      setPreview(current.size);
      return;
    }
    const element = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-rps-drop-id], [data-rps-drop-end]");
    let target: SheetDropTarget | undefined;
    if (element) {
      const targetId =
        (element.dataset.rpsDropId ?? element.dataset.rpsDropEnd) || undefined;
      const forbidden = flattenSheetBlocks([block]).some(
        (b) => b.id === targetId,
      );
      if (!forbidden) {
        if (element.dataset.rpsDropEnd !== undefined)
          target = {
            targetId,
            placement: "inside",
            tab: element.dataset.rpsTab || undefined,
          };
        else {
          const rect = element.getBoundingClientRect();
          const ratio = (event.clientY - rect.top) / rect.height;
          target = {
            targetId,
            placement:
              element.dataset.rpsContainer === "true" &&
              ratio > 0.25 &&
              ratio < 0.75
                ? "inside"
                : ratio < 0.5
                  ? "before"
                  : "after",
          };
        }
      }
    }
    current.target = target;
    onDrag({ id: block.id, x: event.clientX, y: event.clientY, target });
  }
  function finish(event: PointerEvent<HTMLButtonElement>, cancel = false) {
    const current = interaction.current;
    interaction.current = undefined;
    if (!current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    if (!cancel && current.moved) {
      if (current.kind === "resize" && current.size)
        onResize?.(block.id, current.size);
      if (current.kind === "drag" && current.target)
        onMove?.(block.id, current.target);
    }
    setPreview(undefined);
    onDrag(undefined);
  }
  function cancel() {
    interaction.current = undefined;
    setPreview(undefined);
    onDrag(undefined);
  }
  const gesture = (kind: Interaction["kind"]) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => begin(e, kind),
    onPointerMove: move,
    onPointerUp: finish,
    onPointerCancel: (e: PointerEvent<HTMLButtonElement>) => finish(e, true),
    onLostPointerCapture: cancel,
  });
  return (
    <div
      ref={frame}
      data-rps-drop-id={block.id}
      data-rps-container={block.type === "container"}
      className={`rps-width-${block.width} rps-component rps-sized rps-tone-${block.tone ?? "default"} ${editing ? "rps-frame-editing" : ""} ${editing && block.type !== "container" ? "rps-editable" : ""} ${selected ? "rps-selected" : ""} ${drag?.id === block.id ? "rps-dragging" : ""} ${hint ? `rps-drop-${hint}` : ""}`}
      style={
        {
          "--rps-root-span": span,
          "--rps-parent-span": span,
          ...(block.columns ? { "--rps-columns": block.columns } : {}),
          ...(height ? { minHeight: height } : {}),
        } as CSSProperties
      }
    >
      {children}
      {editing && block.type !== "container" && (
        <button
          type="button"
          className="rps-select-component"
          aria-label={`Editar componente ${block.title}`}
          aria-pressed={selected}
          onClick={() => onSelect?.(block.id)}
        />
      )}
      {editing && (
        <>
          <button
            type="button"
            className="rps-drag-handle"
            aria-label={`Arrastar ${block.title}`}
            title="Arraste para mover este componente"
            {...gesture("drag")}
            onKeyDown={(e) => {
              if (e.key === "Escape") cancel();
            }}
          >
            <GripVertical size={16} />
          </button>
          <button
            type="button"
            className="rps-resize-handle"
            aria-label={`Redimensionar ${block.title}`}
            title={
              equalWidth
                ? "A largura é distribuída pela linha. Arraste para ajustar a altura."
                : "Arraste para ajustar largura e altura. Use as setas pelo teclado; Home restaura o tamanho."
            }
            {...gesture("resize")}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                cancel();
                return;
              }
              if (e.key === "Home") {
                e.preventDefault();
                onResize?.(block.id, { span: undefined, minHeight: undefined });
                return;
              }
              if (
                !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                  e.key,
                )
              )
                return;
              e.preventDefault();
              const step = 1;
              onResize?.(block.id, {
                span: equalWidth
                  ? block.span
                  : clamp(
                      span +
                        (e.key === "ArrowLeft"
                          ? -step
                          : e.key === "ArrowRight"
                            ? step
                            : 0),
                      1,
                      12,
                    ),
                minHeight: clamp(
                  (height ??
                    Math.round(
                      frame.current?.getBoundingClientRect().height ?? 48,
                    )) +
                    (e.key === "ArrowUp"
                      ? -16
                      : e.key === "ArrowDown"
                        ? 16
                        : 0),
                  24,
                  2000,
                ),
              });
            }}
          >
            <MoveDiagonal2 size={15} />
          </button>
          {preview && (
            <output className="rps-size-label">
              {Math.round((span / 12) * 100)}% × {height}px
            </output>
          )}
        </>
      )}
    </div>
  );
}
