import { useState } from "react";
import { CharacterSheetHeader } from "@dnd-manager/game-ui/character-sheet-header";
import {
  CharacterSheetSection,
  CharacterSheetDerivedTile,
  CharacterSheetPlayAttributeCard,
} from "@dnd-manager/game-ui/character-sheet-fields";
import { CharacterTabStrip } from "@dnd-manager/game-ui/character-tab-strip";
import { WeaponAttackTile } from "@dnd-manager/game-ui/weapon-attack-tile";
import { HpSummaryGrid } from "@dnd-manager/game-ui/hp-summary-grid";
import { HpValue } from "@dnd-manager/game-ui/hp-value";
import { HpActionButtons } from "@dnd-manager/game-ui/hp-action-buttons";
import { ResourcePill } from "@dnd-manager/game-ui/resource-pill";
import { CharacterCheckRow } from "@dnd-manager/game-ui/character-check-row";
import { Button } from "../../components/ui/Button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { flattenSheetBlocks, type SheetDropTarget } from "./sheetTree";
import {
  SheetBlockFrame,
  type BlockSize,
  type BlockDrag,
} from "./SheetBlockFrame";
import type {
  PackageDefinition,
  SheetBlock,
  SheetAttack,
  RuleCollectionItem,
  SheetButtonValues,
} from "./model";
import { CollectionList } from "./CollectionList";
import { getCollectionItems } from "./collections";
import { sheetPages } from "./sheetPages";
import { SheetPageTabs } from "./SheetPageTabs";
import { SheetActionButton } from "./SheetActionButton";
import {
  evaluateRuleFormula,
  getResourceMaximum,
  getSheetResourceValues,
  errorMessage,
  type TestState,
} from "./runtime";

const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

/** This renderer understands component contracts, never attribute names or game rules. */
export function PackageSheet({
  definition: d,
  state,
  onFieldChange,
  onResourceChange,
  onRoll,
  onVitalChange,
  disabled,
  onSelectBlock,
  selectedBlockId,
  onButton,
  onMoveBlock,
  onResizeBlock,
  onCollectionChange,
  onAction,
  pageId,
  onPageChange,
}: {
  definition: PackageDefinition;
  state: TestState;
  disabled?: boolean;
  onSelectBlock?: (id: string) => void;
  selectedBlockId?: string;
  onButton?: (
    block: Extract<SheetBlock, { type: "button" }>,
    values: SheetButtonValues,
  ) => boolean | void;
  onMoveBlock?: (id: string, target: SheetDropTarget) => void;
  onResizeBlock?: (id: string, size: BlockSize) => void;
  onCollectionChange?: (id: string, items: RuleCollectionItem[]) => void;
  onAction?: (id: string) => void;
  pageId?: string;
  onPageChange?: (id: string) => void;
  onFieldChange: (id: string, value: string | number | boolean) => void;
  onResourceChange: (id: string, value: number) => void;
  onRoll: (id: string) => void;
  onVitalChange: (
    block: Extract<SheetBlock, { type: "vital" }>,
    operation: "heal" | "damage",
    amount: number,
  ) => void;
}) {
  const [selectedTab, setSelectedTab] = useState("");
  const [localPage, setLocalPage] = useState("");
  const pageDefs = sheetPages(d);
  const activePage = pageDefs.some((p) => p.id === (pageId ?? localPage))
    ? (pageId ?? localPage)!
    : pageDefs[0].id;
  const blocks = (d.sheet?.blocks ?? []).filter(
    (b) =>
      !d.sheet?.pages?.length || (b.pageId ?? pageDefs[0].id) === activePage,
  );
  const tabs = [...new Set(blocks.flatMap((b) => (b.tab ? [b.tab] : [])))];
  const activeTab = tabs.includes(selectedTab) ? selectedTab : tabs[0];
  const [checkSearch, setCheckSearch] = useState("");
  const [pages, setPages] = useState<Record<string, number>>({});
  const [drag, setDrag] = useState<BlockDrag>();
  function value(id?: string): string | number | boolean {
    const field = d.fields.find((f) => f.id === id);
    if (!field) return "—";
    if (field.type !== "formula")
      return state.fields[field.id] ?? field.initial;
    try {
      return evaluateRuleFormula(`field.${field.id}`, d, state);
    } catch {
      return "—";
    }
  }
  const numeric = (id?: string) => Number(value(id)) || 0;
  function maximum(id: string) {
    try {
      return getResourceMaximum(id, d, state);
    } catch {
      return 0;
    }
  }
  function rollText(id: string) {
    const roll = d.rolls.find((r) => r.id === id);
    if (!roll) return "Sem rolagem";
    try {
      const count = evaluateRuleFormula(roll.count, d, state);
      const modifier = evaluateRuleFormula(roll.modifier, d, state);
      return `${count}d${roll.sides}${modifier ? ` ${signed(modifier)}` : ""}`;
    } catch {
      return "Expressão inválida";
    }
  }
  function attackBonus(id: string) {
    const r = d.rolls.find((r) => r.id === id);
    try {
      return signed(r ? evaluateRuleFormula(r.modifier, d, state) : 0);
    } catch {
      return "—";
    }
  }
  function renderBlock(block: SheetBlock) {
    if (block.type === "collection") {
      const c = d.collections?.find((c) => c.id === block.collectionId);
      return c ? (
        <CollectionList
          collection={c}
          block={block}
          definition={d}
          items={getCollectionItems(c.id, d, state)}
          disabled={disabled || !onCollectionChange}
          onChange={(items) => onCollectionChange?.(c.id, items)}
          onAction={onAction}
        />
      ) : (
        <p className="rp-muted">Escolha os dados desta lista no painel.</p>
      );
    }
    if (block.type === "text") {
      const text = block.fieldId
        ? `${block.prefix ?? ""}${String(value(block.fieldId))}${block.suffix ?? ""}`
        : block.text;
      return (
        <div className={`rps-text rps-text-${block.textStyle ?? "body"}`}>
          {text}
        </div>
      );
    }
    if (block.type === "resource") {
      let current: number, max: number;
      try {
        const values = getSheetResourceValues(block, d, state);
        current = values.current;
        max = values.maximum;
      } catch (error) {
        return <p className="rp-muted">{errorMessage(error)}</p>;
      }
      return (
        <div className="rps-primitive-resource">
          {block.display === "summary" && (
            <HpSummaryGrid>
              <HpValue label="Atual" value={current} />
              <HpValue label="Máximo" value={max} />
            </HpSummaryGrid>
          )}
          {block.display !== "bar" && block.display !== "summary" && (
            <output aria-label={block.title}>
              {current} / {max}
            </output>
          )}
          {block.display !== "number" && (
            <progress
              className="rps-vital-progress"
              max={max || 1}
              value={current}
              aria-label={`${block.title}: ${current} de ${max}`}
            />
          )}
        </div>
      );
    }
    if (block.type === "button")
      return (
        <SheetActionButton
          block={block}
          disabled={disabled}
          initial={Object.fromEntries(
            d.fields
              .filter((f) => f.type === "number")
              .map((f) => [f.id, numeric(f.id)]),
          )}
          onRun={(values) => onButton?.(block, values)}
        />
      );
    if (block.type === "container") {
      const selectedPage = onSelectBlock
        ? block.children.findIndex((child) =>
            flattenSheetBlocks([child]).some((b) => b.id === selectedBlockId),
          )
        : -1;
      const page = Math.min(
        Math.max(0, selectedPage >= 0 ? selectedPage : (pages[block.id] ?? 0)),
        Math.max(0, block.children.length - 1),
      );
      const children =
        block.layout === "carousel" || block.layout === "tabs"
          ? block.children.slice(page, page + 1)
          : block.children;
      return (
        <div
          className={`rps-container rps-container-${block.layout} ${block.flow === "row" ? "rps-container-row" : ""}`}
        >
          {(block.layout !== "group" || onSelectBlock) && (
            <div className="rps-container-heading">
              <strong>{block.title}</strong>
              {onSelectBlock && (
                <button
                  type="button"
                  onClick={() => onSelectBlock(block.id)}
                  aria-label={`Editar componente ${block.title}`}
                >
                  Editar organização
                </button>
              )}
            </div>
          )}
          {block.layout === "tabs" && (
            <CharacterTabStrip
              label={`Abas de ${block.title}`}
              tabs={block.children.map((child, index) => ({
                key: String(index),
                label: child.title,
              }))}
              activeTab={String(page)}
              onChange={(key) => {
                onSelectBlock?.(block.id);
                setPages({ ...pages, [block.id]: Number(key) });
              }}
            />
          )}
          {!children.length && (
            <p className="rp-muted rps-container-empty">
              {onSelectBlock
                ? "Selecione este contêiner e adicione componentes dentro dele."
                : ""}
            </p>
          )}
          <div
            className={
              block.layout === "carousel"
                ? "rps-carousel-page"
                : "rps-container-grid"
            }
          >
            {renderBlocks(
              children,
              block.layout === "carousel" || block.layout === "tabs"
                ? 1
                : (block.columns ?? 2),
              block.id,
              undefined,
              block.flow === "row",
            )}
          </div>
          {block.layout === "carousel" && block.children.length > 0 && (
            <div className="rps-carousel-controls">
              <button
                type="button"
                aria-label={`Anterior em ${block.title}`}
                disabled={page === 0}
                onClick={() => {
                  onSelectBlock?.(block.id);
                  setPages({ ...pages, [block.id]: page - 1 });
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <span>
                {page + 1} / {block.children.length} ·{" "}
                {block.children[page]?.title}
              </span>
              <button
                type="button"
                aria-label={`Próximo em ${block.title}`}
                disabled={page === block.children.length - 1}
                onClick={() => {
                  onSelectBlock?.(block.id);
                  setPages({ ...pages, [block.id]: page + 1 });
                }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      );
    }
    if (block.type === "fields")
      return (
        <div className="rps-fields">
          {block.items.map((item) => {
            const field = d.fields.find((f) => f.id === item.fieldId);
            const v = value(item.fieldId);
            return (
              <label className="rp-field" key={item.id}>
                <span>{item.label}</span>
                {field?.type === "formula" ? (
                  <output>{String(v)}</output>
                ) : field?.type === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={!!v}
                    onChange={(e) =>
                      onFieldChange(item.fieldId, e.target.checked)
                    }
                  />
                ) : block.multiline && field?.type === "text" ? (
                  <textarea
                    className="input-base min-h-40"
                    value={String(v)}
                    onChange={(e) =>
                      onFieldChange(item.fieldId, e.target.value)
                    }
                  />
                ) : (
                  <input
                    type={field?.type === "number" ? "number" : "text"}
                    value={String(v)}
                    onChange={(e) =>
                      onFieldChange(
                        item.fieldId,
                        field?.type === "number"
                          ? Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                )}
              </label>
            );
          })}
        </div>
      );
    if (block.type === "attributes")
      return (
        <div className="rps-attributes">
          {block.items.map((item) => (
            <CharacterSheetPlayAttributeCard
              key={item.id}
              label={item.shortLabel || item.label}
              name={item.label}
              score={numeric(item.scoreFieldId)}
              check={signed(numeric(item.modifierFieldId))}
              save={
                item.saveFieldId ? signed(numeric(item.saveFieldId)) : undefined
              }
              proficient={
                item.saveProficiencyFieldId
                  ? Boolean(value(item.saveProficiencyFieldId))
                  : false
              }
              onCheck={() => onRoll(item.rollId)}
              onSave={
                item.saveRollId ? () => onRoll(item.saveRollId!) : undefined
              }
            />
          ))}
        </div>
      );
    if (block.type === "stats")
      return (
        <div className="rps-stats">
          {block.items.map((item) => {
            const v = value(item.fieldId);
            const display = `${item.signed && typeof v === "number" ? signed(v) : typeof v === "boolean" ? (v ? "Sim" : "Não") : v}${item.suffix ?? ""}`;
            const tile = (
              <CharacterSheetDerivedTile label={item.label} value={display} />
            );
            return item.rollId ? (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                aria-label={`Rolar ${item.label}`}
                onClick={() => onRoll(item.rollId!)}
                className="rounded-lg text-left focus-visible:ring-2 focus-visible:ring-accent"
              >
                {tile}
              </button>
            ) : (
              <div key={item.id}>{tile}</div>
            );
          })}
        </div>
      );
    if (block.type === "checks")
      return (
        <div className="grid gap-2">
          <label className="rp-field">
            <span className="sr-only">Buscar em {block.title}</span>
            <input
              aria-label={`Buscar em ${block.title}`}
              placeholder={`Buscar em ${block.title.toLocaleLowerCase()}…`}
              value={checkSearch}
              onChange={(e) => setCheckSearch(e.target.value)}
            />
          </label>
          <div className="rps-checks">
            {block.items
              .filter((i) =>
                i.label
                  .toLocaleLowerCase()
                  .includes(checkSearch.toLocaleLowerCase()),
              )
              .map((item) => {
                const training = item.training;
                const stepIndex = training
                  ? training.steps.findIndex(
                      (step) => step.value === value(training.fieldId),
                    )
                  : -1;
                const step = training?.steps[stepIndex];
                return (
                  <CharacterCheckRow
                    key={item.id}
                    label={item.label}
                    bonus={signed(numeric(item.valueFieldId))}
                    training={step?.label}
                    trained={stepIndex > 0}
                    onRoll={() => onRoll(item.rollId)}
                    onTrainingChange={
                      training
                        ? () =>
                            onFieldChange(
                              training.fieldId,
                              training.steps[
                                (stepIndex + 1) % training.steps.length
                              ].value,
                            )
                        : undefined
                    }
                  />
                );
              })}
          </div>
          {!block.items.some((i) =>
            i.label
              .toLocaleLowerCase()
              .includes(checkSearch.toLocaleLowerCase()),
          ) && <p className="rp-muted">Nenhum teste encontrado.</p>}
        </div>
      );
    if (block.type === "vital")
      return (
        <VitalBlock
          key={block.id}
          label={block.title}
          current={state.resources[block.resourceId] ?? 0}
          maximum={maximum(block.resourceId)}
          temporary={
            block.temporaryFieldId ? numeric(block.temporaryFieldId) : undefined
          }
          disabled={disabled}
          onTemporary={(n) =>
            block.temporaryFieldId && onFieldChange(block.temporaryFieldId, n)
          }
          onApply={(mode, amount) => onVitalChange(block, mode, amount)}
        />
      );
    if (block.type === "resources")
      return (
        <div className="rps-resources">
          {block.resourceIds
            .filter((id) => !block.hideEmpty || maximum(id) > 0)
            .map((id) => {
              const r = d.resources.find((r) => r.id === id);
              if (!r) return null;
              const max = maximum(id),
                current = state.resources[id] ?? max;
              return (
                <ResourcePill
                  key={id}
                  label={r.name}
                  current={current}
                  max={max}
                  onDecrease={
                    disabled
                      ? undefined
                      : () => onResourceChange(id, current - 1)
                  }
                  onIncrease={
                    disabled
                      ? undefined
                      : () => onResourceChange(id, current + 1)
                  }
                />
              );
            })}
        </div>
      );
    return (
      <div className="rps-attacks">
        {block.items.map((item) => (
          <AttackBlock
            key={item.id}
            item={item}
            name={
              item.nameFieldId ? String(value(item.nameFieldId)) : item.name
            }
            attackBonus={attackBonus(item.attackRollId)}
            damage={rollText(item.damageRollId)}
            disabled={disabled}
            onRoll={onRoll}
          />
        ))}
      </div>
    );
  }
  function renderBlocks(
    items: SheetBlock[],
    containerColumns?: number,
    parentId?: string,
    tab?: string,
    equalWidth = false,
  ) {
    return (
      <div
        className="rps-grid"
        style={
          containerColumns
            ? ({
                "--rps-parent-columns": containerColumns,
              } as React.CSSProperties)
            : undefined
        }
      >
        {items.map((block) => (
          <SheetBlockFrame
            key={block.id}
            block={block}
            editing={!!onSelectBlock}
            selected={selectedBlockId === block.id}
            columns={containerColumns ?? 12}
            drag={drag}
            onSelect={onSelectBlock}
            onDrag={setDrag}
            onMove={onMoveBlock}
            onResize={onResizeBlock}
            equalWidth={equalWidth}
          >
            {block.type === "container" ||
            block.chrome === "plain" ||
            (block.chrome !== "card" &&
              (block.type === "text" ||
                block.type === "button" ||
                block.type === "resource")) ? (
              renderBlock(block)
            ) : (
              <CharacterSheetSection title={block.title} className="h-full">
                {renderBlock(block)}
              </CharacterSheetSection>
            )}
          </SheetBlockFrame>
        ))}
        {!!drag && onSelectBlock && (
          <div
            className={`rps-drop-end ${drag.target?.placement === "inside" && drag.target.targetId === parentId && drag.target.tab === tab ? "rps-drop-active" : ""}`}
            data-rps-drop-end={parentId ?? ""}
            data-rps-tab={tab ?? ""}
          >
            Solte aqui para mover{" "}
            {parentId ? "para este grupo" : "para a ficha"}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="rps-sheet">
      {d.sheet?.nameFieldId && (
        <CharacterSheetHeader
          name={String(
            value(d.sheet?.nameFieldId) === "—"
              ? d.entityName
              : value(d.sheet?.nameFieldId),
          )}
          summary={
            d.sheet.summaryFieldId
              ? String(value(d.sheet.summaryFieldId))
              : d.entityName
          }
          portrait={
            d.sheet.portraitFieldId
              ? String(value(d.sheet.portraitFieldId))
              : undefined
          }
        />
      )}
      {!!d.sheet?.pages?.length && (
        <SheetPageTabs
          pages={pageDefs}
          activePage={activePage}
          onChange={(id) => {
            setLocalPage(id);
            onPageChange?.(id);
          }}
        />
      )}
      {!blocks.length && (
        <div className="rp-inline-empty">
          <h3>
            {pageDefs.find((p) => p.id === activePage)?.label ||
              "Monte a ficha do seu jogo"}
          </h3>
          <p>
            {onSelectBlock
              ? "Escolha um componente ou uma lista pronta para adicionar nesta aba."
              : "Esta aba ainda não tem componentes."}
          </p>
        </div>
      )}
      <fieldset disabled={disabled} className="contents">
        {renderBlocks(blocks.filter((b) => !b.tab))}
        {!!tabs.length && (
          <>
            <CharacterTabStrip
              tabs={tabs.map((tab) => ({ key: tab, label: tab }))}
              activeTab={activeTab}
              onChange={setSelectedTab}
            />
            {renderBlocks(
              blocks.filter((b) => b.tab === activeTab),
              undefined,
              undefined,
              activeTab,
            )}
          </>
        )}
      </fieldset>
      {drag && (
        <div
          className="rps-drag-preview"
          style={{ left: drag.x + 12, top: drag.y + 12 }}
          aria-live="polite"
        >
          {drag.target
            ? drag.target.placement === "inside"
              ? "Mover para dentro"
              : drag.target.placement === "before"
                ? "Mover antes"
                : "Mover depois"
            : "Escolha onde soltar"}
        </div>
      )}
    </div>
  );
}

function AttackBlock({
  item,
  name,
  attackBonus,
  damage,
  disabled,
  onRoll,
}: {
  item: SheetAttack;
  name: string;
  attackBonus: string;
  damage: string;
  disabled?: boolean;
  onRoll: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid content-start gap-2">
      <WeaponAttackTile
        name={name}
        hands={item.hands}
        improvised={false}
        attackBonus={attackBonus}
        damage={damage}
        damageTitle="Rolar o dano no laboratório"
        onRollAttack={() => !disabled && onRoll(item.attackRollId)}
        onRollDamage={() => !disabled && onRoll(item.damageRollId)}
        onOpen={() => setOpen(!open)}
      />
      {open && (
        <div className="rounded-lg border border-border bg-bg-subtle p-3 text-xs text-textMuted">
          <p>
            {item.description ||
              "Ataque e dano usam as rolagens vinculadas pelo pacote."}
          </p>
          {item.criticalRollId && (
            <Button
              size="sm"
              className="mt-2"
              disabled={disabled}
              onClick={() => onRoll(item.criticalRollId!)}
            >
              Rolar dano crítico
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function VitalBlock({
  label,
  current,
  maximum,
  temporary,
  onTemporary,
  onApply,
  disabled,
}: {
  label: string;
  current: number;
  maximum: number;
  temporary?: number;
  disabled?: boolean;
  onTemporary: (n: number) => void;
  onApply: (mode: "heal" | "damage", amount: number) => void;
}) {
  const [mode, setMode] = useState<"heal" | "damage" | null>(null);
  const [amount, setAmount] = useState(1);
  return (
    <div className="grid gap-3">
      <HpSummaryGrid>
        <HpValue
          label="Atual"
          value={current}
          tone={current <= 0 ? "danger" : undefined}
        />
        <HpValue label="Máximo" value={maximum} />
      </HpSummaryGrid>
      <progress
        className="rps-vital-progress"
        aria-label={`${label}: ${current} de ${maximum}`}
        value={Math.max(0, current)}
        max={Math.max(1, maximum)}
      />
      {temporary !== undefined && (
        <label className="rp-field rps-temporary">
          <span>Temporários</span>
          <input
            aria-label={`${label} temporários`}
            type="number"
            min={0}
            value={temporary}
            onChange={(e) => onTemporary(Math.max(0, Number(e.target.value)))}
          />
        </label>
      )}
      <HpActionButtons
        compact
        onHeal={() => setMode("heal")}
        onDamage={() => setMode("damage")}
      />
      {mode && (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              Number.isSafeInteger(amount) &&
              amount > 0 &&
              amount <= 100000
            ) {
              onApply(mode, amount);
              setMode(null);
            }
          }}
        >
          <label className="rp-field">
            <span>
              {mode === "heal" ? "Quantidade de cura" : "Quantidade de dano"}
            </span>
            <input
              autoFocus
              aria-label={
                mode === "heal" ? "Quantidade de cura" : "Quantidade de dano"
              }
              type="number"
              min={1}
              max={100000}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={
                disabled ||
                !Number.isSafeInteger(amount) ||
                amount <= 0 ||
                amount > 100000
              }
            >
              Aplicar
            </Button>
            <Button onClick={() => setMode(null)}>Cancelar</Button>
          </div>
        </form>
      )}
    </div>
  );
}
