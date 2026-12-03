import { newRuleId, type SheetBlock } from "./model.ts";

export function flattenSheetBlocks(blocks: SheetBlock[]): SheetBlock[] {
  return blocks.flatMap((b) => [
    b,
    ...(b.type === "container" ? flattenSheetBlocks(b.children) : []),
  ]);
}
export function findSheetBlock(blocks: SheetBlock[], id?: string) {
  return flattenSheetBlocks(blocks).find((b) => b.id === id);
}
export function mapSheetBlocks(
  blocks: SheetBlock[],
  update: (b: SheetBlock) => SheetBlock | undefined,
): SheetBlock[] {
  return blocks.flatMap((b) => {
    const next = update(b);
    if (!next) return [];
    return [
      {
        ...next,
        ...(next.type === "container"
          ? { children: mapSheetBlocks(next.children, update) }
          : {}),
      } as SheetBlock,
    ];
  });
}
export function insertSheetBlock(
  blocks: SheetBlock[],
  block: SheetBlock,
  parentId?: string,
): SheetBlock[] {
  if (!parentId) return [...blocks, block];
  const parent = findSheetBlock(blocks, parentId);
  if (parent?.type !== "container")
    throw new Error("Escolha um grupo, seção ou carrossel como destino.");
  return mapSheetBlocks(blocks, (b) =>
    b.id === parentId && b.type === "container"
      ? { ...b, children: [...b.children, block] }
      : b,
  );
}
export function moveSheetBlock(
  blocks: SheetBlock[],
  id: string,
  delta: number,
): SheetBlock[] {
  const index = blocks.findIndex((b) => b.id === id);
  if (index >= 0) {
    const next = [...blocks];
    if (index + delta >= 0 && index + delta < blocks.length)
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
    return next;
  }
  return blocks.map((b) =>
    b.type === "container"
      ? { ...b, children: moveSheetBlock(b.children, id, delta) }
      : b,
  );
}
export function reparentSheetBlock(
  blocks: SheetBlock[],
  id: string,
  parentId?: string,
) {
  const node = findSheetBlock(blocks, id);
  if (!node) throw new Error("Componente não encontrado.");
  if (flattenSheetBlocks([node]).some((b) => b.id === parentId))
    throw new Error("Um componente não pode ser colocado dentro dele mesmo.");
  const next = insertSheetBlock(
    mapSheetBlocks(blocks, (b) => (b.id === id ? undefined : b)),
    node,
    parentId,
  );
  function depth(items: SheetBlock[], level = 1): number {
    return Math.max(
      level,
      ...items.map((b) =>
        b.type === "container" ? depth(b.children, level + 1) : level,
      ),
    );
  }
  if (depth(next) > 8) throw new Error("Use até oito níveis de organização.");
  return next;
}
export function cloneSheetBlock(block: SheetBlock): SheetBlock {
  return {
    ...structuredClone(block),
    id: newRuleId(),
    ...(block.type === "container"
      ? { children: block.children.map(cloneSheetBlock) }
      : {}),
  } as SheetBlock;
}

export type SheetDropTarget = {
  targetId?: string;
  placement: "before" | "after" | "inside";
  tab?: string;
  pageId?: string;
};

/** Moves a complete subtree; rules stay untouched and descendants can never contain their parent. */
export function dropSheetBlock(
  blocks: SheetBlock[],
  id: string,
  target: SheetDropTarget,
): SheetBlock[] {
  const node = findSheetBlock(blocks, id);
  if (!node) throw new Error("Componente não encontrado.");
  if (flattenSheetBlocks([node]).some((b) => b.id === target.targetId))
    throw new Error("Não é possível arrastar um grupo para dentro dele mesmo.");
  const destination = findSheetBlock(blocks, target.targetId);
  if (target.targetId && !destination)
    throw new Error("Destino não encontrado.");
  const parent =
    target.placement === "inside"
      ? destination
      : flattenSheetBlocks(blocks).find(
          (b) =>
            b.type === "container" &&
            b.children.some((c) => c.id === target.targetId),
        );
  if (parent && parent.type !== "container")
    throw new Error("Solte dentro de um grupo, seção ou carrossel.");
  const reparented = reparentSheetBlock(blocks, id, parent?.id);
  const moved = {
    ...node,
    tab: parent
      ? undefined
      : target.placement === "inside"
        ? target.tab
        : destination?.tab,
  };
  if (moved.tab === undefined) delete moved.tab;
  const pageId = parent
    ? undefined
    : target.placement === "inside"
      ? target.pageId
      : destination?.pageId;
  if (pageId) moved.pageId = pageId;
  else delete moved.pageId;
  const removed = mapSheetBlocks(reparented, (b) =>
    b.id === id ? undefined : b,
  );
  function insert(items: SheetBlock[]): SheetBlock[] {
    if (target.placement === "inside") return [...items, moved];
    const index = items.findIndex((b) => b.id === target.targetId);
    if (index < 0) throw new Error("Destino não encontrado.");
    const next = [...items];
    next.splice(index + (target.placement === "after" ? 1 : 0), 0, moved);
    return next;
  }
  return parent
    ? mapSheetBlocks(removed, (b) =>
        b.id === parent.id && b.type === "container"
          ? { ...b, children: insert(b.children) }
          : b,
      )
    : insert(removed);
}
