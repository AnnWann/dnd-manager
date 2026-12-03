import { newRuleId, type PackageDefinition, type RuleSheet } from "./model.ts";
export const DEFAULT_PAGE = {
  id: "main",
  label: "Ficha",
  icon: "sheet" as const,
};
export function sheetPages(d: PackageDefinition) {
  return d.sheet?.pages?.length ? d.sheet.pages : [DEFAULT_PAGE];
}
export function addSheetPage(d: PackageDefinition, label = "Nova aba") {
  const page = { id: newRuleId(), label, icon: "sheet" as const };
  return {
    definition: {
      ...d,
      sheet: {
        ...(d.sheet ?? { version: 1 as const, blocks: [] }),
        pages: [...sheetPages(d), page],
      },
    },
    pageId: page.id,
  };
}
export function reorderSheetPage(
  d: PackageDefinition,
  pageId: string,
  delta: number,
): PackageDefinition {
  const pages = [...sheetPages(d)],
    index = pages.findIndex((p) => p.id === pageId);
  if (index < 0 || index + delta < 0 || index + delta >= pages.length) return d;
  [pages[index], pages[index + delta]] = [pages[index + delta], pages[index]];
  return {
    ...d,
    sheet: {
      ...(d.sheet ?? { version: 1, blocks: [] }),
      pages,
      blocks: (d.sheet?.blocks ?? []).map((b) => ({
        ...b,
        pageId: b.pageId ?? sheetPages(d)[0].id,
      })),
    },
  };
}
export function removeSheetPage(
  d: PackageDefinition,
  pageId: string,
): PackageDefinition {
  const old = sheetPages(d),
    pages = old.filter((p) => p.id !== pageId);
  if (!pages.length) throw new Error("Mantenha pelo menos uma aba na ficha.");
  return {
    ...d,
    sheet: {
      ...(d.sheet ?? { version: 1, blocks: [] }),
      pages,
      blocks: (d.sheet?.blocks ?? []).map((b) => ({
        ...b,
        pageId:
          (b.pageId ?? old[0].id) === pageId
            ? pages[0].id
            : (b.pageId ?? old[0].id),
      })),
    },
  };
}
export const PAGE_ICONS: Record<
  NonNullable<NonNullable<RuleSheet["pages"]>[number]["icon"]>,
  string
> = {
  sheet: "Ficha",
  abilities: "Habilidades",
  spells: "Magias",
  equipment: "Equipamento",
  inventory: "Inventário",
  profile: "Perfil",
  nature: "Natureza",
  checks: "Proficiências",
  settings: "Configuração",
};
