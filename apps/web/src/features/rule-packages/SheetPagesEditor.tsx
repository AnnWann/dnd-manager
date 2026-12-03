import { useState } from "react";
import { Plus, Settings2, ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { newRuleId, type PackageDefinition, type RuleSheet } from "./model";
import {
  sheetPages,
  addSheetPage,
  reorderSheetPage,
  removeSheetPage,
  PAGE_ICONS,
} from "./sheetPages";

export function SheetPagesEditor({
  definition: d,
  activePage,
  onPageChange,
  onChange,
}: {
  definition: PackageDefinition;
  activePage: string;
  onPageChange: (id: string) => void;
  onChange: (d: PackageDefinition) => void;
}) {
  const [open, setOpen] = useState(false);
  const pages = sheetPages(d),
    page = pages.find((p) => p.id === activePage) ?? pages[0];
  const sheet = d.sheet ?? { version: 1 as const, blocks: [] };
  return (
    <div className="rpc-pages-editor">
      <div className="rpc-page-tools">
        <span>ABAS DA FICHA</span>
        <Button
          size="sm"
          onClick={() => {
            const next = addSheetPage(d);
            onChange(next.definition);
            onPageChange(next.pageId);
            setOpen(true);
          }}
        >
          <Plus size={14} />
          Nova aba
        </Button>
        <Button size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Settings2 size={14} />
          Organizar abas
        </Button>
      </div>
      {open && (
        <div className="rpc-page-settings">
          <label className="rp-field">
            <span>Nome desta aba</span>
            <Input
              key={`${page.id}:${page.label}`}
              defaultValue={page.label}
              onBlur={(e) => {
                const label = e.target.value.trim() || page.label;
                onChange({
                  ...d,
                  sheet: {
                    ...sheet,
                    pages: pages.map((p) =>
                      p.id === page.id ? { ...p, label } : p,
                    ),
                  },
                });
              }}
            />
          </label>
          <label className="rp-field">
            <span>Ícone</span>
            <Select
              value={page.icon ?? "sheet"}
              onChange={(e) =>
                onChange({
                  ...d,
                  sheet: {
                    ...sheet,
                    pages: pages.map((p) =>
                      p.id === page.id
                        ? {
                            ...p,
                            icon: e.target.value as NonNullable<
                              RuleSheet["pages"]
                            >[number]["icon"],
                          }
                        : p,
                    ),
                  },
                })
              }
            >
              {Object.entries(PAGE_ICONS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
          <div className="rp-toolbar">
            <Button
              size="sm"
              aria-label="Mover aba para esquerda"
              disabled={pages[0].id === page.id}
              onClick={() => onChange(reorderSheetPage(d, page.id, -1))}
            >
              <ArrowLeft size={14} />
            </Button>
            <Button
              size="sm"
              aria-label="Mover aba para direita"
              disabled={pages.at(-1)?.id === page.id}
              onClick={() => onChange(reorderSheetPage(d, page.id, 1))}
            >
              <ArrowRight size={14} />
            </Button>
            <Button
              size="sm"
              disabled={pages.length <= 1}
              onClick={() => {
                const next = removeSheetPage(d, page.id);
                onChange(next);
                onPageChange(sheetPages(next)[0].id);
              }}
            >
              Remover aba e preservar blocos
            </Button>
          </div>
        </div>
      )}
      <details className="rpc-header-editor">
        <summary>Cabeçalho: nome, retrato e resumo</summary>
        {!sheet.nameFieldId ? (
          <Button
            size="sm"
            disabled={d.fields.length > 197}
            onClick={() => {
              const prefix = `header_${newRuleId().slice(0, 8)}`;
              const fields = ["name", "summary", "portrait"].map(
                (key, index) => ({
                  id: `${prefix}_${key}`,
                  name: ["Nome do personagem", "Resumo", "URL do retrato"][
                    index
                  ],
                  type: "text" as const,
                  initial: index === 0 ? "Personagem" : "",
                  formula: "",
                  section: "Cabeçalho",
                }),
              );
              onChange({
                ...d,
                fields: [...d.fields, ...fields],
                sheet: {
                  ...sheet,
                  nameFieldId: fields[0].id,
                  summaryFieldId: fields[1].id,
                  portraitFieldId: fields[2].id,
                },
              });
            }}
          >
            Adicionar cabeçalho
          </Button>
        ) : (
          <div className="rpc-page-settings">
            {(
              [
                ["nameFieldId", "Nome"],
                ["summaryFieldId", "Resumo"],
                ["portraitFieldId", "Retrato (URL HTTPS)"],
              ] as const
            ).map(([key, label]) => {
              const field = d.fields.find((f) => f.id === sheet[key]);
              return (
                <div className="grid gap-2" key={key}>
                  <label className="rp-field">
                    <span>{label}: campo usado</span>
                    <Select
                      value={sheet[key] ?? ""}
                      onChange={(e) =>
                        onChange({
                          ...d,
                          sheet: {
                            ...sheet,
                            [key]: e.target.value || undefined,
                          },
                        })
                      }
                    >
                      <option value="">Não exibir</option>
                      {d.fields
                        .filter((f) => f.type === "text")
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </Select>
                  </label>
                  {field && (
                    <label className="rp-field">
                      <span>Valor inicial de {label.toLowerCase()}</span>
                      <Input
                        value={String(field.initial)}
                        onChange={(e) =>
                          onChange({
                            ...d,
                            fields: d.fields.map((f) =>
                              f.id === field.id
                                ? { ...f, initial: e.target.value }
                                : f,
                            ),
                          })
                        }
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </details>
    </div>
  );
}
