import {
  ScrollText,
  Sparkles,
  WandSparkles,
  Shield,
  Backpack,
  UserRound,
  Leaf,
  BadgeCheck,
  SlidersHorizontal,
} from "lucide-react";
import { CharacterTabStrip } from "@dnd-manager/game-ui/character-tab-strip";
import type { RuleSheet } from "./model";
const icons = {
  sheet: ScrollText,
  abilities: Sparkles,
  spells: WandSparkles,
  equipment: Shield,
  inventory: Backpack,
  profile: UserRound,
  nature: Leaf,
  checks: BadgeCheck,
  settings: SlidersHorizontal,
};
export function SheetPageTabs({
  pages,
  activePage,
  onChange,
}: {
  pages: NonNullable<RuleSheet["pages"]>;
  activePage: string;
  onChange: (id: string) => void;
}) {
  return (
    <CharacterTabStrip
      label="Abas da ficha"
      tabs={pages.map((p) => ({
        key: p.id,
        label: p.label,
        icon: icons[p.icon ?? "sheet"],
      }))}
      activeTab={activePage}
      onChange={onChange}
    />
  );
}
