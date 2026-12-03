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
