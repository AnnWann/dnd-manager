import { SkillProficiencySelector } from "../characters/proficiencies/SkillProficiencySelector"
import { creatureChallengeActions, creatureDefeatXp, estimateCreatureChallenge, resolveChallengeSpells } from "../../models/creatures/CreatureChallenge"
import { inferCreatureHitDice, normalizeCreatureHitDice } from "../../models/creatures/CreatureHitDice"
import { CREATURE_ATTRIBUTE_LABELS, CREATURE_SKILL_OPTIONS } from "../../models/creatures/CreatureRolls"
import type { Attribute } from "../../models/sheet/Attribute"
import type { Skill } from "../../models/sheet/Skills"
import { Select as SharedSelect } from "../../components/ui/Select"
import {
  ClipboardPaste,
  FileImage,
  ImagePlus,
  Plus,
  Trash2,
} from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"

import { Button } from "../../components/ui/Button"
import { Input } from "../../components/ui/Input"
import { Modal } from "../../components/ui/Modal"
import { Textarea } from "../../components/ui/Textarea"
import { uploadImage } from "../../lib/uploadImage"
import { DamageAffinityEditor } from "../combat/DamageAffinityEditor"
import { useMagicContext } from "../../contexts/magicContext"
import { CreatureSpellcastingEditor } from "./CreatureSpellcastingEditor"
import { getCreatureJsonTemplate } from "./creatureCompendiumIO"
import { damageTypeLabel, HP_EFFECT_TYPE_OPTIONS, type HpEffectType } from "../../models/combat/Damage"
import {
  createCreatureFeature,
  getCreatureProficiencyBonusFromChallengeRating,
  normalizeCompendiumCreature,
  type CompendiumCreature,
  type CreatureAbilityScores,
  type CreatureFeature,
  type CreatureFeatureField,
  type CreatureFeatureMechanics,
  type CreatureSide,
} from "../../models/creatures/CompendiumCreature"

type CreatureEditorDialogProps = {
  creature: CompendiumCreature
  ownerOptions?: Array<{ id: string; name: string }>
  onClose: () => void
  onSave: (creature: CompendiumCreature) => void
}

const selectClassName =
  "h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm text-textH shadow-theme-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"

const FEATURE_GROUPS: Array<{
  field: CreatureFeatureField
  label: string
  singular: string
}> = [
  { field: "traits", label: "Traços e habilidades", singular: "traço" },
  { field: "actions", label: "Ações", singular: "ação" },
  { field: "bonusActions", label: "Ações bônus", singular: "ação bônus" },
  { field: "reactions", label: "Reações", singular: "reação" },
  {
    field: "legendaryActions",
    label: "Ações lendárias",
    singular: "ação lendária",
  },
]

export function CreatureEditorDialog({
  creature,
  ownerOptions = [],
  onClose,
  onSave,
}: CreatureEditorDialogProps) {
  const [draft, setDraft] = useState(() => normalizeCompendiumCreature(creature))
  const [section,setSection]=useState(0)
  const [uploading, setUploading] = useState(false)
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonText, setJsonText] = useState("")
  const [jsonError, setJsonError] = useState<string>()

  useEffect(() => {
    setDraft(normalizeCompendiumCreature(creature))
    setJsonOpen(false)
    setJsonText("")
    setJsonError(undefined)
  }, [creature])

  const { getSpellByIndex } = useMagicContext()
  const estimate = draft.challengeEstimate?.offenseSource === "sheet"
    ? { ...draft.challengeEstimate, spells: resolveChallengeSpells(draft, getSpellByIndex) }
    : draft.challengeEstimate
  const challengeSheet = { ...draft, challengeEstimate: estimate }
  const fromSheet = estimate?.offenseSource === "sheet"
  const offense = fromSheet ? creatureChallengeActions(challengeSheet) : undefined
  const challenge = estimateCreatureChallenge(challengeSheet)
  const affinityLabels = draft.damageAffinities.map(affinity => {
    const kind = { immunity: "Imunidade", resistance: "Resistência", vulnerability: "Vulnerabilidade" }[affinity.kind]
    const qualifier = affinity.qualifier === "nonmagical" ? " não mágico" : affinity.qualifier === "magical" ? " mágico" : ""
    return `${kind} a ${damageTypeLabel(affinity.damageType)}${qualifier}`
  })
  const adoptedRating = challenge?.rating ?? draft.challengeRating
  const xp = creatureDefeatXp({ ...draft, challengeRating: adoptedRating })

  function patch(patchValue: Partial<CompendiumCreature>) {
    setDraft((current) => ({ ...current, ...patchValue }))
  }

  function patchAbility(
    attribute: keyof CreatureAbilityScores,
    value: number,
  ) {
    setDraft((current) => ({
      ...current,
      abilityScores: {
        ...current.abilityScores,
        [attribute]: value,
      },
    }))
  }

  function patchFeatureGroup(
    field: CreatureFeatureField,
    features: CreatureFeature[],
  ) {
    setDraft((current) => ({ ...current, [field]: features }))
  }

  async function handleCreatureImage(file: File | undefined) {
    if (!file) return

    setUploading(true)
    try {
      const url = await uploadImage(file)
      patch({ sheetImageUrl: url })
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Falha ao importar imagem.",
      )
    } finally {
      setUploading(false)
    }
  }

  async function pasteJsonFromClipboard() {
    try {
      const clipboardText = await navigator.clipboard.readText()
      setJsonText(clipboardText)
      setJsonError(undefined)
    } catch {
      setJsonError(
        "O navegador não permitiu ler a área de transferência. Cole o JSON manualmente no campo abaixo.",
      )
    }
  }

  function applyPastedJson() {
    try {
      const payload = parsePastedJson(jsonText)
      const importedCreature = normalizeCompendiumCreature(payload)

      setDraft((current) => ({
        ...importedCreature,
        id: current.id,
        createdAt: current.createdAt,
        updatedAt: Date.now(),
        sheetImageUrl:
          importedCreature.sheetImageUrl ?? current.sheetImageUrl,
      }))
      setJsonError(undefined)
      setJsonText("")
      setJsonOpen(false)
    } catch (error) {
      setJsonError(
        error instanceof Error
          ? error.message
          : "Não foi possível interpretar o JSON.",
      )
    }
  }

  function save() {
    if (!normalizeCreatureHitDice(draft.hitDice)) return
    const name = draft.name.trim()
    if (!name) return

    onSave(
      normalizeCompendiumCreature({
        ...challengeSheet,
        name,
        updatedAt: Date.now(),
      }),
    )
  }

  return (
    <Modal
      title={
        creature.name === "Nova criatura"
          ? "Criar criatura"
          : `Editar ${creature.name}`
      }
      onClose={onClose}
      className="max-w-5xl"
    >
      <div className="grid gap-2"><nav aria-label="Seções da criatura" className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-border bg-bg-elevated py-2">{["Identidade","Combate","Defesas e perícias","Magias","Habilidades e ações","Notas","Importar JSON"].map((label,index)=><button key={label} type="button" aria-pressed={section===index} onClick={()=>setSection(index)} className={`rounded-md px-3 py-2 text-xs font-medium ${section===index?"game-selected":"text-textMuted hover:bg-bg-subtle"}`}>{label}</button>)}</nav>
        <div hidden={section!==6}>        <section className="rounded-xl border border-border bg-bg-subtle p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-textH">
                Preencher criatura com JSON
              </h3>
              <p className="mt-1 text-xs text-textMuted">
                O JSON aceita todos os campos da ficha, incluindo nome básico,
                afinidades de dano, mecânicas estruturadas de ataques e drops.
                Itens em drops aceitam o mesmo schema completo do compêndio de
                itens; o modelo mostra um item comum mínimo. IDs e timestamps
                são gerados automaticamente. Formatos antigos continuam sendo
                migrados.
              </p>
            </div>

            <Button
              variant={jsonOpen ? "primary" : "secondary"}
              onClick={() => {
                setJsonOpen((current) => !current)
                setJsonError(undefined)
              }}
            >
              <ClipboardPaste className="h-4 w-4" />
              {jsonOpen ? "Fechar JSON" : "Colar JSON"}
            </Button>
          </div>

          {jsonOpen ? (
            <div className="mt-4 grid gap-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-textMuted">
                  Aceita um objeto único, uma lista com uma criatura ou blocos
                  cercados por <code>```json</code>.
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void pasteJsonFromClipboard()}
                >
                  <ClipboardPaste className="h-4 w-4" />
                  Colar da área de transferência
                </Button>
              </div>

              <Textarea
                className="min-h-64 font-mono text-xs leading-5"
                value={jsonText}
                onChange={(event) => {
                  setJsonText(event.target.value)
                  setJsonError(undefined)
                }}
                placeholder={JSON_PLACEHOLDER}
                autoFocus
              />

              {jsonError ? (
                <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
                  {jsonError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2">
                <Button
                  onClick={() => {
                    setJsonText("")
                    setJsonError(undefined)
                    setJsonOpen(false)
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  onClick={applyPastedJson}
                  disabled={!jsonText.trim()}
                >
                  Aplicar JSON ao formulário
                </Button>
              </div>
            </div>
          ) : null}
        </section>

</div>
        <div hidden={section!==0}>        <section className="grid gap-4 rounded-xl border border-border bg-bg-subtle p-4 lg:grid-cols-[240px_1fr]">
          <div className="grid content-start gap-3">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-border bg-bg">
              {draft.sheetImageUrl ? (
                <img
                  src={draft.sheetImageUrl}
                  alt={`Imagem de ${draft.name}`}
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <div className="grid justify-items-center gap-2 px-4 text-center text-textMuted">
                  <FileImage className="h-12 w-12" />
                  <span className="text-xs">Sem imagem da criatura</span>
                </div>
              )}
            </div>

            <p className="text-xs leading-5 text-textMuted">
              Use uma arte, retrato ou token que represente visualmente o
              monstro. Essa imagem também será usada na iniciativa.
            </p>

            <label className="cursor-pointer">
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploading}
                onChange={(event) =>
                  void handleCreatureImage(event.target.files?.[0])
                }
              />
              <span className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border bg-bg text-sm font-medium text-textH shadow-theme-sm transition-colors hover:border-borderStrong hover:bg-bg-subtle">
                <ImagePlus className="h-4 w-4" />
                {uploading ? "Enviando…" : "Importar imagem da criatura"}
              </span>
            </label>

            {draft.sheetImageUrl ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => patch({ sheetImageUrl: undefined })}
              >
                <Trash2 className="h-4 w-4" />
                Remover imagem
              </Button>
            ) : null}
          </div>

          <div className="grid content-start gap-4">
            <SectionTitle
              title="Identificação"
              description="Somente os dados que o mestre costuma consultar durante jogo e combate."
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome verdadeiro">
                <Input
                  value={draft.name}
                  onChange={(event) => patch({ name: event.target.value })}
                  autoFocus={!jsonOpen}
                />
              </Field>
              <TextInput
                label="Nome básico"
                value={draft.basicName}
                placeholder="Ex.: Goblin, Bugbear, Cultista…"
                onChange={(basicName) => patch({ basicName })}
              />
              <Field label="Tipo de acompanhante">
                <SharedSelect className={selectClassName} value={draft.controlKind ?? "companion"}
                  onChange={event => patch({ controlKind: event.target.value as CompendiumCreature["controlKind"] })}>
                  <option value="familiar">Familiar</option>
                  <option value="companion">Acompanhante</option>
                  <option value="mount">Montaria</option>
                </SharedSelect>
              </Field>
              <label className="flex items-center gap-2 text-xs text-textMuted sm:col-span-2">
                <input type="checkbox" checked={draft.showInCompanions === true}
                  onChange={event => patch({ showInCompanions: event.target.checked })} />
                Exibir em Acompanhantes do grupo (apenas nome e imagem para os jogadores)
              </label>
              <p className="text-xs leading-5 text-textMuted sm:col-span-2">
                O nome básico é o que os jogadores veem na iniciativa até o mestre revelar o nome verdadeiro ou definir um nome de combate.
              </p>

              <TextInput
                label="Categoria"
                value={draft.category}
                placeholder="Monstro, humanoide, morto-vivo…"
                onChange={(category) => patch({ category })}
              />
              <TextInput
                label="Tamanho"
                value={draft.size}
                placeholder="Médio"
                onChange={(size) => patch({ size })}
              />
              <div className="grid gap-2">
                <label className="flex items-center gap-2 text-sm text-textH">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.challengeEstimate)}
                    onChange={event => patch({
                      challengeRating: adoptedRating,
                      challengeEstimate: event.target.checked
                        ? { damagePerRound: 0, accuracy: 3, accuracyKind: "attack", hpMultiplier: 1, offenseSource: "sheet" }
                        : undefined,
                    })}
                  />
                  Calcular nível de desafio
                </label>
                {estimate ? (
                  <div className="grid gap-2">
                    <Field label="Dados ofensivos">
                      <SharedSelect value={fromSheet ? "sheet" : "manual"}
                        onChange={event => patch({ challengeEstimate: { ...estimate, offenseSource: event.target.value === "sheet" ? "sheet" : undefined } })}>
                        <option value="sheet">Usar ações da ficha</option>
                        <option value="manual">Informar manualmente</option>
                      </SharedSelect>
                    </Field>
                    {fromSheet && offense ? (
                      <>
                        <p className="text-xs text-textMuted">
                          {offense.selected.length
                            ? `Rotina: ${offense.selected.map(action => action.name).join(", ")} · ${offense.selected.reduce((sum, action) => sum + action.damage, 0).toLocaleString("pt-BR")} de dano médio por rodada.`
                            : "Configure uma ação com dano na ficha, selecione uma rotina ou informe o dano manualmente."}
                        </p>
                        {offense.options.length > 0 ? (
                          <label className="flex items-center gap-2 text-sm text-textH">
                            <input type="checkbox" checked={estimate.routine !== undefined}
                              onChange={event => patch({ challengeEstimate: { ...estimate, routine: event.target.checked
                                ? Object.fromEntries(offense.selected.map(action => [action.id, 1]))
                                : undefined } })} />
                            Escolher ações e magias da rodada
                          </label>
                        ) : null}
                        {offense.options.some(option => option.spellRoll !== undefined) ? (
                          <p className="text-xs text-textMuted">O dano de magia em área considera um alvo. Ajuste a estimativa manualmente para uma rotina que costuma atingir vários.</p>
                        ) : null}
                        {estimate.routine && offense.options.some(option => option.slot !== undefined) ? (
                          <p className="text-xs text-textMuted">Magias do mesmo círculo dividem os espaços disponíveis. O total mostrado considera esse limite.</p>
                        ) : null}
                        {estimate.routine && offense.options.map(({ id, name, max }) => (
                          <Field key={id} label={`${name} · usos por rodada`}>
                            <Input type="number" min={0} max={max} step={1} value={estimate.routine?.[id] ?? 0}
                              onChange={event => patch({ challengeEstimate: { ...estimate, routine: {
                                ...estimate.routine,
                                [id]: Math.max(0, Math.min(max, Math.trunc(Number(event.target.value)))),
                              } } })} />
                          </Field>
                        ))}
                      </>
                    ) : (
                      <>
                        <Field label="Dano médio por rodada inteira">
                          <Input type="number" min={0} step="any" value={estimate.damagePerRound}
                            onChange={event => patch({ challengeEstimate: { ...estimate, damagePerRound: Math.max(0, Number(event.target.value)) } })} />
                        </Field>
                        <Field label="Referência ofensiva">
                          <SharedSelect value={estimate.accuracyKind}
                            onChange={event => patch({ challengeEstimate: { ...estimate, accuracyKind: event.target.value === "save" ? "save" : "attack" } })}>
                            <option value="attack">Bônus de ataque</option>
                            <option value="save">CD de resistência</option>
                          </SharedSelect>
                        </Field>
                        <Input aria-label="Valor do bônus de ataque ou da CD" type="number" value={estimate.accuracy}
                          onChange={event => patch({ challengeEstimate: { ...estimate, accuracy: Number(event.target.value) } })} />
                      </>
                    )}
                    <Field label="Multiplicador de PV efetivos">
                      <Input type="number" min={0.1} step="any" value={estimate.hpMultiplier}
                        onChange={event => patch({ challengeEstimate: { ...estimate, hpMultiplier: Math.max(0.1, Number(event.target.value)) } })} />
                    </Field>
                    {draft.maxHp !== undefined ? (
                      <p className="text-xs text-textMuted">{draft.maxHp} PV na ficha · {(draft.maxHp * estimate.hpMultiplier).toLocaleString("pt-BR")} PV efetivos para o ND.</p>
                    ) : null}
                    {affinityLabels.length ? (
                      <p className="text-xs text-textMuted">{affinityLabels.join(" · ")}. Ajuste o multiplicador conforme o dano que o grupo costuma causar.</p>
                    ) : null}
                    <p className="text-sm text-textH">{challenge
                      ? `ND estimado ${challenge.rating} · Defesa ${challenge.defense} · Ofensa ${challenge.offense}`
                      : draft.maxHp === undefined || draft.armorClass === undefined
                        ? "Preencha PV máximos e CA para estimar o ND."
                        : "ND estimado indisponível sem uma ação válida na rotina."}</p>
                  </div>
                ) : (
                  <TextInput label="Nível de desafio" value={draft.challengeRating} placeholder="Ex.: 5"
                    onChange={challengeRating => patch({ challengeRating })} />
                )}
                <span className="text-xs text-textMuted">Proficiência +{getCreatureProficiencyBonusFromChallengeRating(adoptedRating)}</span>
                <Field label={`XP por derrota · ${xp.toLocaleString("pt-BR")} XP`}>
                  <Input type="number" min={0} step={1} value={draft.defeatXp ?? ""} placeholder="Automático pelo ND"
                    onChange={event => patch({ defeatXp: event.target.value === "" ? undefined : Math.max(0, Math.trunc(Number(event.target.value))) })} />
                </Field>
              </div>
              <TextInput
                label="Pasta"
                value={draft.folder ?? ""}
                placeholder="Ex.: Mortos-vivos, Chefes, Mar..."
                onChange={(folder) => patch({ folder: folder || undefined })}
              />

              <Field label="Lado padrão">
                <SharedSelect
                  className={selectClassName}
                  value={draft.defaultSide}
                  onChange={(event) =>
                    patch({ defaultSide: event.target.value as CreatureSide })
                  }
                >
                  <option value="enemy">Inimigo</option>
                  <option value="ally">Aliado</option>
                  <option value="neutral">Neutro</option>
                </SharedSelect>
              </Field>

              <Field label="Controlador">
                <SharedSelect
                  className={selectClassName}
                  value={draft.ownerUserId ?? ""}
                  onChange={(event) =>
                    patch({
                      ownerUserId: event.target.value || undefined,
                    })
                  }
                >
                  <option value="">Somente mestre</option>
                  {ownerOptions.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name}
                    </option>
                  ))}
                </SharedSelect>
              </Field>
              <p className="text-xs leading-5 text-textMuted sm:col-span-2">
                Um controlador recebe acesso à ficha completa da criatura durante
                a sessão e pode realizar suas rolagens. Use para familiares,
                montarias, companheiros e invocações persistentes.
              </p>

              <label className="flex items-center gap-3 rounded-lg border border-border bg-bg p-3 text-sm text-textH sm:col-span-2">
                <input
                  type="checkbox"
                  checked={draft.unique}
                  onChange={(event) => patch({ unique: event.target.checked })}
                />
                Criatura única — não numerar cópias automaticamente
              </label>

              {draft.unique ? (
                <NumberField
                  label="Iniciativas por rodada"
                  value={draft.initiativeTurns}
                  min={1}
                  onChange={(value) =>
                    patch({ initiativeTurns: Math.max(1, Math.trunc(value ?? 1)) })
                  }
                />
              ) : null}
            </div>
          </div>
        </section>

</div>
        <div hidden={section!==1}>        <section className="rounded-xl border border-border bg-bg-subtle p-4">
          <SectionTitle
            title="Combate"
            description="Valores usados ao adicionar a criatura à iniciativa."
          />

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <NumberField
              label="Iniciativa"
              value={draft.initiativeBonus}
              onChange={(value) => patch({ initiativeBonus: value ?? 0 })}
            />
            <NumberField
              label="CA"
              value={draft.armorClass}
              onChange={(value) => patch({ armorClass: value })}
            />
            <NumberField
              label="PV máximos"
              value={draft.maxHp}
              min={0}
              onChange={(value) => patch({ maxHp: value })}
            />
            <div className="col-span-2 grid gap-1">
              <TextInput label="Dados de vida" value={draft.hitDice ?? ""} placeholder="Ex.: 6d8+18"
                onChange={hitDice => patch({ hitDice })} />
              <Button size="sm" variant="secondary" onClick={() => patch({ hitDice: inferCreatureHitDice(draft) })}>Reestimar pelos PV / ND</Button>
              <p className="text-[11px] text-textMuted">Estimados nas fichas antigas usando PV, porte e CON; ND é a referência sem PV. Editar não altera os PV máximos.</p>
              {!normalizeCreatureHitDice(draft.hitDice) ? <p role="alert" className="text-xs text-danger">Use uma fórmula como 6d8+18.</p> : null}
            </div>
            <TextInput
              label="Deslocamento"
              value={draft.speed}
              placeholder="9 m"
              onChange={(speed) => patch({ speed })}
            />
            <NumberField
              label="Percepção passiva"
              value={draft.passivePerception}
              onChange={(value) => patch({ passivePerception: value })}
            />
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {(
              Object.keys(draft.abilityScores) as Array<
                keyof CreatureAbilityScores
              >
            ).map((attribute) => (
              <NumberField
                key={attribute}
                label={attribute.toUpperCase()}
                value={draft.abilityScores[attribute]}
                onChange={(value) => patchAbility(attribute, value ?? 10)}
              />
            ))}
          </div>
        </section>

</div>
        <div hidden={section!==2}>        <section className="rounded-xl border border-border bg-bg-subtle p-4">
          <SectionTitle title="Referência rápida" />
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <TextInput
              label="Testes de resistência"
              value={draft.savingThrows}
              placeholder="DES +5, SAB +3"
              onChange={(savingThrows) => patch({ savingThrows })}
            />
            <TextInput
              label="Bônus de perícias em texto"
              value={draft.skills}
              placeholder="Percepção +5, Furtividade +7"
              onChange={(skills) => patch({ skills })}
            />
            <details className="md:col-span-2">
              <summary>Grau de proficiência por perícia</summary>
              <p className="my-2 text-xs text-textMuted">
                Ao escolher um grau, o bônus daquela perícia passa a ser calculado pelo atributo e pelo ND.
                Sem proficiência configurada, vale o bônus em texto, se houver.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {CREATURE_SKILL_OPTIONS.map(({ skill, label }) => (
                  <div key={skill} className="grid gap-1">
                    <span className="text-xs text-textMuted">{label}</span>
                    <SkillProficiencySelector
                      label={`Proficiência em ${label}`}
                      value={draft.skillProficiencies?.[skill] ?? "none"}
                      onChange={level => {
                        const skillProficiencies = { ...draft.skillProficiencies }
                        if (level === "none") delete skillProficiencies[skill]
                        else skillProficiencies[skill] = level
                        patch({ skillProficiencies })
                      }}
                    />
                  </div>
                ))}
              </div>
            </details>
            <div className="md:col-span-2">
              <DamageAffinityEditor
                value={draft.damageAffinities}
                onChange={(damageAffinities) => patch({ damageAffinities })}
                title="Imunidades, resistências e vulnerabilidades"
                description="Estruturadas para que dano aplicado pela iniciativa seja corrigido automaticamente. Campos antigos em texto continuam sendo preservados no JSON."
              />
            </div>
            <TextInput
              label="Imunidades a condições"
              value={draft.conditionImmunities}
              onChange={(conditionImmunities) =>
                patch({ conditionImmunities })
              }
            />
            <TextInput
              label="Sentidos"
              value={draft.senses}
              onChange={(senses) => patch({ senses })}
            />
            <TextInput
              label="Idiomas"
              value={draft.languages}
              onChange={(languages) => patch({ languages })}
            />
          </div>
        </section>

</div>
        <div hidden={section!==3}>        <CreatureSpellcastingEditor
          creature={draft}
          onChange={(spellcasting) => patch({ spellcasting })}
        />

</div>
        <div hidden={section!==4}>        <section className="rounded-xl border border-border bg-bg-subtle p-4">
          <SectionTitle
            title="Habilidades e ações"
            description="Adicione cada traço, ação ou reação separadamente, com nome e descrição próprios."
          />

          <div className="mt-4 grid gap-4">
            {FEATURE_GROUPS.map((group) => (
              <FeatureListEditor
                key={group.field}
                label={group.label}
                singular={group.singular}
                features={draft[group.field]}
                onChange={(features) =>
                  patchFeatureGroup(group.field, features)
                }
              />
            ))}
          </div>
        </section>

</div>
        <div hidden={section!==5}>        <section className="rounded-xl border border-border bg-bg-subtle p-4">
          <SectionTitle
            title="Notas de combate"
            description="Observações gerais que não representam uma habilidade independente."
          />
          <Textarea
            className="mt-4 min-h-32"
            value={draft.combatNotes}
            onChange={(event) => patch({ combatNotes: event.target.value })}
          />
        </section>
</div>
      </div>

      <div className="sticky bottom-0 z-10 mt-3 flex justify-end gap-2 border-t border-border bg-bg-elevated py-2">
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={save} disabled={!draft.name.trim()}>
          Salvar criatura
        </Button>
      </div>
    </Modal>
  )
}

function FeatureListEditor({
  label,
  singular,
  features,
  onChange,
}: {
  label: string
  singular: string
  features: CreatureFeature[]
  onChange: (features: CreatureFeature[]) => void
}) {
  function patchFeature(id: string, patch: Partial<CreatureFeature>) {
    onChange(
      features.map((feature) =>
        feature.id === id ? { ...feature, ...patch } : feature,
      ),
    )
  }

  return (
    <div className="rounded-xl border border-border bg-bg p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-textH">{label}</h4>
          <p className="mt-0.5 text-xs text-textMuted">
            {features.length} {features.length === 1 ? "entrada" : "entradas"}
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            onChange([
              ...features,
              createCreatureFeature({ name: `Novo ${singular}` }),
            ])
          }
        >
          <Plus className="h-4 w-4" />
          Adicionar {singular}
        </Button>
      </div>

      {features.length > 0 ? (
        <div className="mt-3 grid gap-3">
          {features.map((feature, index) => (
            <article
              key={feature.id}
              className="rounded-lg border border-border bg-bg-subtle p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-textMuted">
                  {index + 1}. {feature.name.trim() || `Sem nome`}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  title={`Remover ${singular}`}
                  onClick={() =>
                    onChange(features.filter((entry) => entry.id !== feature.id))
                  }
                >
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </div>

              <div className="mt-2 grid gap-3">
                <Field label="Nome">
                  <Input
                    value={feature.name}
                    placeholder={`Nome do ${singular}`}
                    onChange={(event) =>
                      patchFeature(feature.id, { name: event.target.value })
                    }
                  />
                </Field>
                <Field label="Descrição">
                  <Textarea
                    className="min-h-24"
                    value={feature.description}
                    placeholder="Descreva o efeito, ativação, alcance e demais regras."
                    onChange={(event) =>
                      patchFeature(feature.id, {
                        description: event.target.value,
                      })
                    }
                  />
                </Field>
                <CreatureFeatureMechanicsEditor
                  usage={feature.usage}
                  onUsageChange={usage => patchFeature(feature.id, { usage })}
                  value={feature.mechanics}
                  onChange={(mechanics) => patchFeature(feature.id, { mechanics })}
                />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-3 rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-textMuted">
          Nenhuma entrada adicionada.
        </div>
      )}
    </div>
  )
}

function CreatureFeatureUsageEditor({
  value,
  onChange,
}: {
  value?: CreatureFeature["usage"]
  onChange: (value?: CreatureFeature["usage"]) => void
}) {
  return (
    <div className="grid gap-2 rounded-lg border border-border bg-bg p-3">
      <label className="flex items-center gap-2 text-xs font-semibold text-textH">
        <input type="checkbox" checked={Boolean(value)}
          onChange={event => onChange(event.target.checked ? { max: 3, reset: "longRest" } : undefined)} />
        Limitar usos / cargas desta ação
      </label>
      {value ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <NumberField label="Usos máximos" value={value.max}
            onChange={max => onChange({ ...value, max: Math.max(1, Math.min(1000, Math.trunc(max ?? 1))) })} />
          <Field label="Recuperação">
            <SharedSelect className={selectClassName} value={value.reset}
              onChange={event => onChange({ ...value, reset: event.target.value as "shortRest" | "longRest" | "manual" })}>
              <option value="longRest">Descanso longo / por dia</option>
              <option value="shortRest">Descanso curto</option>
              <option value="manual">Manual</option>
            </SharedSelect>
          </Field>
          <p className="text-[11px] text-textMuted sm:col-span-2">
            O uso é consumido ao resolver a ação durante a iniciativa. O mestre pode recuperar as cargas pela ficha da criatura.
          </p>
        </div>
      ) : null}
    </div>
  )
}

function CreatureFeatureMechanicsEditor({
  value,
  onChange,
  usage,
  onUsageChange,
}: {
  value?: CreatureFeatureMechanics
  onChange: (value?: CreatureFeatureMechanics) => void
  usage?: CreatureFeature["usage"]
  onUsageChange: (value?: CreatureFeature["usage"]) => void
}) {
  const current: CreatureFeatureMechanics = value ?? {
    kind: "attack",
    attackType: "weapon",
    rangeType: "melee",
    attackBonus: 0,
    attribute: "str",
    magical: false,
    damage: [],
  }
  const enabled = Boolean(value)
  function patch(fields: Record<string, unknown>) {
    onChange({ ...current, ...fields } as CreatureFeatureMechanics)
  }
  function changeKind(kind: CreatureFeatureMechanics["kind"]) {
    const damage = current.damage
    if (kind === "attack") onChange({ kind, attackType: "weapon", rangeType: "melee", attackBonus: 0, attribute: "str", magical: false, damage })
    if (kind === "save") onChange({ kind, saveAttribute: "dex", dc: 13, onSuccess: "half", damage })
    if (kind === "check") onChange({ kind, checkType: "ability", checkAttribute: "str", dc: 13, onSuccess: "none", damage })
    if (kind === "contest") onChange({ kind, actorType: "skill", actorAttribute: "str", actorSkill: "athletics", actorBonus: 0, targetType: "skill", targetAttribute: "str", targetSkill: "athletics", damage })
    if (kind === "damage") onChange({ kind, damage })
  }
  const attributeChoices = (["str", "dex", "con", "int", "wis", "cha"] as const)
  const attributeSelect = (value: string, onSelected: (attribute: Attribute) => void) => (
    <SharedSelect className={selectClassName} value={value} onChange={event => onSelected(event.target.value as Attribute)}>
      {attributeChoices.map(attribute => <option key={attribute} value={attribute}>{CREATURE_ATTRIBUTE_LABELS[attribute]}</option>)}
    </SharedSelect>
  )
  const skillSelect = (value: string, onSelected: (skill: Skill) => void) => (
    <SharedSelect className={selectClassName} value={value} onChange={event => onSelected(event.target.value as Skill)}>
      <option value="">Selecione a perícia</option>
      {CREATURE_SKILL_OPTIONS.map(skill => <option key={skill.skill} value={skill.skill}>{skill.label}</option>)}
    </SharedSelect>
  )
  return (
    <div className="rounded-lg border border-accentBorder/60 bg-accentBg/40 p-3">
      <label className="flex items-center gap-2 text-xs font-semibold text-textH">
        <input type="checkbox" checked={enabled} onChange={event => onChange(event.target.checked ? current : undefined)} />
        Estruturar mecanicamente esta característica
      </label>
      <p className="mt-1 text-[11px] leading-5 text-textMuted">
        A descrição permanece livre. Configure como a ação é resolvida para exibir seus dados na ficha e registrar rolagens na sessão.
      </p>
      <div className="mt-3">
        <CreatureFeatureUsageEditor value={usage} onChange={onUsageChange} />
      </div>
      {enabled ? (
        <div className="mt-3 grid gap-3">
          <Field label="Tipo de resolução">
            <SharedSelect className={selectClassName} value={current.kind} onChange={event => changeKind(event.target.value as CreatureFeatureMechanics["kind"])}>
              <option value="attack">Jogada de ataque</option>
              <option value="save">Teste de resistência do alvo (CD)</option>
              <option value="check">Teste de atributo ou perícia do alvo (CD)</option>
              <option value="contest">Disputa / teste contestado</option>
              <option value="damage">Somente dano (sem teste)</option>
            </SharedSelect>
          </Field>

          {current.kind === "attack" ? (
            <>
              <div className="grid gap-2 sm:grid-cols-4">
                <Field label="Origem">
                  <SharedSelect className={selectClassName} value={current.attackType} onChange={event => patch({ attackType: event.target.value })}>
                    <option value="weapon">Arma</option><option value="spell">Magia</option><option value="other">Outro</option>
                  </SharedSelect>
                </Field>
                <Field label="Alcance">
                  <SharedSelect className={selectClassName} value={current.rangeType} onChange={event => patch({ rangeType: event.target.value })}>
                    <option value="melee">Corpo a corpo</option><option value="ranged">À distância</option>
                  </SharedSelect>
                </Field>
                <NumberField label="Bônus de ataque" value={current.attackBonus} onChange={attackBonus => patch({ attackBonus: attackBonus ?? 0 })} />
                <Field label="Atributo">
                  {attributeSelect(current.attribute ?? "str", attribute => patch({ attribute }))}
                </Field>
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <TextInput label="Alcance/reach" value={current.reach ?? ""} placeholder="Ex.: 1,5 m ou 24/96 m" onChange={reach => patch({ reach })} />
                <label className="flex items-end gap-2 pb-2 text-xs text-textH">
                  <input type="checkbox" checked={current.magical === true} onChange={event => patch({ magical: event.target.checked })} />
                  Ataque mágico
                </label>
              </div>
            </>
          ) : null}

          {current.kind === "save" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Resistência exigida do alvo">
                {attributeSelect(current.saveAttribute, saveAttribute => patch({ saveAttribute }))}
              </Field>
              <NumberField label="Classe de dificuldade (CD)" value={current.dc} onChange={dc => patch({ dc: dc ?? 10 })} />
            </div>
          ) : null}

          {current.kind === "check" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Tipo de teste do alvo">
                <SharedSelect className={selectClassName} value={current.checkType} onChange={event => patch({ checkType: event.target.value })}>
                  <option value="ability">Teste de atributo</option><option value="skill">Teste de perícia</option>
                </SharedSelect>
              </Field>
              {current.checkType === "skill"
                ? <Field label="Perícia exigida">{skillSelect(current.checkSkill ?? "", checkSkill => patch({ checkSkill }))}</Field>
                : <Field label="Atributo exigido">{attributeSelect(current.checkAttribute, checkAttribute => patch({ checkAttribute }))}</Field>}
              <NumberField label="Classe de dificuldade (CD)" value={current.dc} onChange={dc => patch({ dc: dc ?? 10 })} />
            </div>
          ) : null}

          {(current.kind === "save" || current.kind === "check") ? (
            <Field label="Dano em caso de sucesso do alvo">
              <SharedSelect className={selectClassName} value={current.onSuccess} onChange={event => patch({ onSuccess: event.target.value })}>
                <option value="none">Nenhum dano</option>
                <option value="half">Metade do dano</option>
                <option value="full">Dano completo</option>
              </SharedSelect>
            </Field>
          ) : null}

          {current.kind === "contest" ? (
            <div className="grid gap-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Rolagem da criatura">
                  <SharedSelect className={selectClassName} value={current.actorType} onChange={event => patch({ actorType: event.target.value })}>
                    <option value="ability">Atributo</option><option value="skill">Perícia</option>
                  </SharedSelect>
                </Field>
                {current.actorType === "skill" ? <Field label="Perícia da criatura">{skillSelect(current.actorSkill ?? "", actorSkill => patch({ actorSkill }))}</Field>
                  : <Field label="Atributo da criatura">{attributeSelect(current.actorAttribute, actorAttribute => patch({ actorAttribute }))}</Field>}
                <NumberField label="Bônus adicional" value={current.actorBonus} onChange={actorBonus => patch({ actorBonus: actorBonus ?? 0 })} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Rolagem oposta do alvo">
                  <SharedSelect className={selectClassName} value={current.targetType} onChange={event => patch({ targetType: event.target.value })}>
                    <option value="ability">Atributo</option><option value="skill">Perícia</option>
                  </SharedSelect>
                </Field>
                {current.targetType === "skill" ? <Field label="Perícia do alvo">{skillSelect(current.targetSkill ?? "", targetSkill => patch({ targetSkill }))}</Field>
                  : <Field label="Atributo do alvo">{attributeSelect(current.targetAttribute, targetAttribute => patch({ targetAttribute }))}</Field>}
              </div>
              <p className="text-[11px] text-textMuted">A criatura rola seu teste e o resultado aparece no log. O alvo faz a rolagem oposta; o sistema não presume seu resultado.</p>
            </div>
          ) : null}

          {current.kind === "damage" ? <p className="text-[11px] text-textMuted">O dano é rolado diretamente, sem ataque ou teste de resistência.</p> : null}

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-textH">Componentes de dano ou cura</span>
              <Button size="sm" variant="ghost" onClick={() => patch({ damage: [...current.damage, { formula: "1d6", damageType: "slashing" }] })}>
                <Plus className="h-3.5 w-3.5" /> Adicionar dano / cura
              </Button>
            </div>
            <div className="grid gap-2">
              {current.damage.map((part, index) => (
                <div key={index} className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-2">
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Input value={part.formula} placeholder="1d6+2" onChange={event => patch({ damage: current.damage.map((item, currentIndex) => currentIndex === index ? { ...item, formula: event.target.value } : item) })} />
                  <SharedSelect className={selectClassName} value={part.damageType} onChange={event => patch({ damage: current.damage.map((item, currentIndex) => currentIndex === index ? { ...item, damageType: event.target.value as HpEffectType } : item) })}>
                    {HP_EFFECT_TYPE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </SharedSelect>
                  <Button size="icon" variant="ghost" title="Remover dano" onClick={() => patch({ damage: current.damage.filter((_, currentIndex) => currentIndex !== index) })}>
                    <Trash2 className="h-4 w-4 text-danger" />
                  </Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
                    <Input value={part.label ?? ""} placeholder="Nome: Ex. Ataque Furtivo, Hex, Marca do Caçador"
                      aria-label={`Nome do componente de dano ${index + 1}`}
                      onChange={event => patch({ damage: current.damage.map((item, currentIndex) => currentIndex === index ? { ...item, label: event.target.value } : item) })} />
                    <label className="flex items-center gap-2 text-xs text-textH">
                      <input type="checkbox" checked={part.optional === true}
                        onChange={event => patch({ damage: current.damage.map((item, currentIndex) => currentIndex === index ? { ...item, optional: event.target.checked } : item) })} />
                      Opcional na iniciativa
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SectionTitle({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-textH">{title}</h3>
      {description ? (
        <p className="mt-1 text-xs text-textMuted">{description}</p>
      ) : null}
    </div>
  )
}

function Field({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <label
      className={`grid gap-1.5 text-xs font-medium text-textH ${className ?? ""}`}
    >
      {label}
      {children}
    </label>
  )
}

function NumberField({
  label,
  value,
  min,
  onChange,
}: {
  label: string
  value: number | undefined
  min?: number
  onChange: (value: number | undefined) => void
}) {
  return (
    <Field label={label}>
      <Input
        type="number"
        min={min}
        value={value ?? ""}
        onChange={(event) => onChange(optionalNumber(event.target.value))}
      />
    </Field>
  )
}

function TextInput({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
}) {
  return (
    <Field label={label}>
      <Input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

function parsePastedJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) throw new Error("Cole um JSON antes de aplicar.")

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")

  let payload: unknown
  try {
    payload = JSON.parse(withoutFence)
  } catch (error) {
    throw new Error(
      error instanceof Error ? `JSON inválido: ${error.message}` : "JSON inválido.",
    )
  }

  if (Array.isArray(payload)) {
    if (payload.length !== 1) {
      throw new Error(
        "O criador aceita uma criatura por vez. Cole uma lista contendo exatamente uma criatura.",
      )
    }
    return payload[0]
  }

  const record = asRecord(payload)
  if (!record) throw new Error("O JSON precisa representar uma criatura.")

  if (record.creature !== undefined) return record.creature

  if (Array.isArray(record.creatures)) {
    if (record.creatures.length !== 1) {
      throw new Error(
        "O criador aceita uma criatura por vez. O campo creatures precisa conter exatamente uma criatura.",
      )
    }
    return record.creatures[0]
  }

  return record
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const JSON_PLACEHOLDER = getCreatureJsonTemplate()
