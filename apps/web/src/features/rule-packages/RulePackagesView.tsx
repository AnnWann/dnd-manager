import { useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  BookOpen,
  Boxes,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Layers3,
  LayoutTemplate,
  PackageOpen,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
  X,
  Dices,
  Zap,
  Heart,
  TrendingUp,
} from "lucide-react";
import { authClient } from "../../auth/auth-client";
import { getLocalUser, LOCAL_AUTH_BYPASS } from "../../auth/local-auth";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import {
  createRulePackage,
  newRuleId,
  PACKAGE_KIND_LABELS,
  type PackageDefinition,
  type RulePackage,
  type TemplateKind,
  type RuleField,
  type RuleResource,
  type RuleRoll,
  type RuleAction,
  type RuleContent,
  type RuleAdvance,
} from "./model";
import {
  duplicatePackage,
  exportPackageFile,
  importPackageFile,
  MAX_PACKAGE_FILE_BYTES,
  releasePackage,
} from "./persistence";
import { usePackageLibrary } from "./usePackageLibrary";
import { errorMessage, validatePackage } from "./runtime";
import { PackageTestBench } from "./TestBench";
import { SheetComposer } from "./SheetComposer";
import fiveEExample from "./examples/fantasia-5e.json";
import "./rule-packages.css";
import "./package-sheet.css";

const ROOT = "/user/rule-packages";
const SECTIONS = [
  { id: "overview", label: "Visão geral", icon: PackageOpen },
  { id: "structure", label: "Estrutura e campos", icon: Boxes },
  { id: "sheet", label: "Composição da ficha", icon: LayoutTemplate },
  { id: "rolls", label: "Rolagens", icon: Dices },
  { id: "resources", label: "Recursos", icon: Heart },
  { id: "actions", label: "Ações", icon: Zap },
  { id: "progression", label: "Progressão", icon: TrendingUp },
  { id: "content", label: "Conteúdo", icon: BookOpen },
  { id: "test", label: "Laboratório", icon: FlaskConical },
  { id: "versions", label: "Versões e licença", icon: ShieldCheck },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

export function RulePackagesView() {
  const { data: session } = authClient.useSession();
  const user = session?.user ?? (LOCAL_AUTH_BYPASS ? getLocalUser() : null);
  if (!user) return null;
  return <PackageStudio key={user.id} ownerId={user.id} author={user.name} />;
}

function PackageStudio({
  ownerId,
  author,
}: {
  ownerId: string;
  author: string;
}) {
  const navigate = useNavigate();
  const { packageId, section = "sheet" } = useParams();
  const library = usePackageLibrary(ownerId);
  const { packages } = library;
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const pack = packages.find((p) => p.id === packageId);
  const activeSection = SECTIONS.find((s) => s.id === section)?.id;

  function persist(
    next: RulePackage[] | ((current: RulePackage[]) => RulePackage[]),
  ) {
    try {
      if (!library.persist(next)) return false;
      setMessage("");
      setNotice("");
      return true;
    } catch (e) {
      setMessage(`Não foi possível salvar: ${errorMessage(e)}`);
      return false;
    }
  }
  function update(definition: PackageDefinition) {
    if (!pack) return;
    persist(
      (current) =>
        current.map((p) =>
          p.id === pack.id
            ? { ...p, draft: definition, updatedAt: new Date().toISOString() }
            : p,
        ),
    );
  }
  function create(template: TemplateKind | "five-e") {
    const next =
      template === "five-e"
        ? {
            ...createRulePackage("blank", author),
            draft: structuredClone(
              fiveEExample.definition,
            ) as PackageDefinition,
          }
        : createRulePackage(template, author);
    if (persist((current) => [...current, next])) {
      setCreating(false);
      navigate(`${ROOT}/${next.id}`);
    }
  }
  function duplicate(p: RulePackage) {
    const next = duplicatePackage(p);
    if (persist((current) => [...current, next])) navigate(`${ROOT}/${next.id}`);
  }
  function remove(p: RulePackage) {
    if (
      !window.confirm(
        `Excluir o pacote “${p.draft.name}” e suas versões locais? Esta ação não pode ser desfeita.`,
      )
    )
      return;
    if (persist((current) => current.filter((entry) => entry.id !== p.id)))
      navigate(ROOT);
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > MAX_PACKAGE_FILE_BYTES)
        throw new Error("O arquivo deve ter no máximo 2 MB.");
      const next = importPackageFile(await file.text());
      if (persist((current) => [...current, next])) navigate(`${ROOT}/${next.id}`);
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  }

  const visible = packages.filter(
    (p) =>
      (filter === "all" || p.draft.kind === filter) &&
      `${p.draft.name} ${p.draft.description}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  const releases = packages.reduce((n, p) => n + p.releases.length, 0);

  return (
    <div className="rp-studio">
      <input
        ref={importRef}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="Importar arquivo de pacote"
        onChange={(e) => void importFile(e.target.files?.[0])}
      />
      <div className="rp-notice">
        <FlaskConical size={16} />
        <span>
          <strong>Estúdio experimental</strong> · Pacotes salvos neste
          navegador. Exporte uma cópia para guardar ou transportar. A conexão
          com campanhas ainda não está disponível.
        </span>
      </div>
      {library.error && (
        <div className="rp-error" role="alert">
          <span>
            {library.canEdit
              ? "Não foi possível salvar. "
              : "Não foi possível carregar os pacotes. "}
            {library.error}
            {library.unsaved &&
              " Há alterações não salvas; exporte uma cópia antes de fechar."}
          </span>
          <Button onClick={() => void library.retry()}>
            {library.canEdit ? "Tentar salvar novamente" : "Tentar carregar novamente"}
          </Button>
        </div>
      )}
      <p className="rp-save-status" role="status" aria-live="polite">
        {{
          loading: "Carregando pacotes…",
          saved: "Alterações salvas neste navegador",
          pending: "Alterações não salvas · aguardando gravação…",
          saving: "Salvando alterações…",
          error: library.unsaved
            ? "Alterações não salvas"
            : "Armazenamento indisponível",
        }[library.status]}
      </p>
      {message && (
        <div className="rp-error" role="alert">
          {message}
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setMessage("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div className="rp-validation" role="status">
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}
      {library.status === "loading" ? (
        <section className="rp-empty" aria-busy="true">
          Carregando sua biblioteca de pacotes…
        </section>
      ) : !packageId ? (
        <>
          <header className="rp-page-heading">
            <div>
              <div className="rp-eyebrow">CRIAÇÃO</div>
              <h1>Pacotes de regras</h1>
              <p>Seu sistema, do primeiro dado à ficha pronta para jogar.</p>
            </div>
            <div className="rp-toolbar">
              <Button
                disabled={!library.canEdit}
                onClick={() => importRef.current?.click()}
              >
                <Upload size={16} />
                Importar
              </Button>
              <Button
                variant="primary"
                onClick={() => setCreating(true)}
                disabled={!library.canEdit}
              >
                <Plus size={17} />
                Criar pacote
              </Button>
            </div>
          </header>
          <section className="rp-intro">
            <div className="rp-intro-symbol">
              <Layers3 size={38} />
            </div>
            <div>
              <h2>As regras começam aqui.</h2>
              <p>
                Construa um sistema do zero ou experimente um modelo. Conecte
                campos, recursos e ações e veja tudo funcionar no laboratório.
              </p>
              <div className="rp-tags">
                <span>
                  <Check size={14} />
                  Sem campanha obrigatória
                </span>
                <span>
                  <Check size={14} />
                  Fichas configuráveis
                </span>
                <span>
                  <Check size={14} />
                  Dados físicos ou digitais
                </span>
              </div>
            </div>
          </section>
          <div className="rp-library-heading">
            <div>
              <h2>
                Minha biblioteca{" "}
                <span className="rp-count">{packages.length}</span>
              </h2>
              <p>
                {releases}{" "}
                {releases === 1
                  ? "versão local criada"
                  : "versões locais criadas"}
              </p>
            </div>
            <div className="rp-library-filters">
              <label className="rp-search">
                <Search size={17} />
                <input
                  aria-label="Buscar pacotes"
                  placeholder="Buscar pacotes…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <Select
                aria-label="Filtrar tipo de pacote"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">Todos os tipos</option>
                <option value="system">Sistemas base</option>
                <option value="extension">Extensões</option>
                <option value="content">Conteúdo</option>
              </Select>
            </div>
          </div>
          {visible.length ? (
            <div className="rp-package-grid">
              {visible.map((p) => (
                <article className="rp-package-card" key={p.id}>
                  <div className="rp-card-top">
                    <span className="rp-package-symbol">
                      <PackageOpen size={25} />
                    </span>
                    <span className="rp-badge">
                      {PACKAGE_KIND_LABELS[p.draft.kind]}
                    </span>
                  </div>
                  <Link className="rp-card-title" to={`${ROOT}/${p.id}`}>
                    {p.draft.name || "Pacote sem nome"}
                  </Link>
                  <p className="rp-card-description">
                    {p.draft.description ||
                      "Um novo conjunto de possibilidades para sua mesa."}
                  </p>
                  <div className="rp-card-metrics">
                    <span>{p.draft.fields.length} campos</span>
                    <span>{p.draft.rolls.length} rolagens</span>
                    <span>{p.draft.actions.length} ações</span>
                  </div>
                  <div className="rp-card-bottom">
                    <span>
                      {p.releases.length
                        ? `v${p.releases.at(-1)!.version} · rascunho editável`
                        : "Rascunho"}
                    </span>
                    <div>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Duplicar ${p.draft.name}`}
                        onClick={() => duplicate(p)}
                      >
                        <Copy size={16} />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Excluir ${p.draft.name}`}
                        onClick={() => remove(p)}
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <section className="rp-empty">
              <PackageOpen size={34} />
              <h2>
                {packages.length
                  ? "Nenhum pacote encontrado"
                  : "Sua próxima mesa começa com uma ideia"}
              </h2>
              <p>
                {packages.length
                  ? "Tente outra busca ou outro tipo de pacote."
                  : "Crie seu primeiro pacote. Os modelos são editáveis e não alteram suas campanhas."}
              </p>
              {!packages.length && (
                <Button
                  variant="primary"
                  onClick={() => setCreating(true)}
                  disabled={!library.canEdit}
                >
                  <Plus size={16} />
                  Criar meu primeiro pacote
                </Button>
              )}
            </section>
          )}
          <div className="rp-template-heading">
            <h2>Um ponto de partida</h2>
            <span>
              Modelos editáveis. O exemplo 5e usa a base aberta SRD 5.1.
            </span>
          </div>
          <div className="rp-template-grid">
            <TemplateCard
              name="Ficha de fantasia 5e"
              description="Nove abas, habilidades, magias, equipamento e inventário configuráveis."
              icon={<LayoutTemplate />}
              onClick={() => create("five-e")}
              disabled={!library.canEdit}
            />
            <TemplateCard
              name="Página em branco"
              description="Defina os conceitos e as regras do seu próprio jogo."
              icon={<WandSparkles />}
              onClick={() => create("blank")}
              disabled={!library.canEdit}
            />
            <TemplateCard
              name="Atributos e d20"
              description="Explore valores derivados, dificuldades e testes com modificadores."
              icon={<Dices />}
              onClick={() => create("d20")}
              disabled={!library.canEdit}
            />
            <TemplateCard
              name="Reserva de dados"
              description="Role vários d6 e conte sucessos em um sistema sem classes."
              icon={<Sparkles />}
              onClick={() => create("pool")}
              disabled={!library.canEdit}
            />
          </div>
        </>
      ) : !pack ? (
        <section className="rp-empty">
          <PackageOpen size={32} />
          <h1>Pacote não encontrado</h1>
          <p>Este pacote não está salvo para sua conta neste navegador.</p>
          <Link to={ROOT}>Voltar à biblioteca</Link>
        </section>
      ) : !activeSection ? (
        <Navigate to={`${ROOT}/${pack.id}`} replace />
      ) : (
        <>
          <Link className="rp-back" to={ROOT}>
            <ArrowLeft size={16} />
            Minha biblioteca
          </Link>
          <header className="rp-page-heading rp-editor-heading">
            <div>
              <div className="rp-eyebrow">
                {PACKAGE_KIND_LABELS[pack.draft.kind]}
              </div>
              <h1>{pack.draft.name || "Pacote sem nome"}</h1>
              <p>Rascunho · salvamento automático neste navegador</p>
            </div>
            <div className="rp-toolbar">
              <Button onClick={() => download(pack.draft)}>
                <Download size={16} />
                Exportar
              </Button>
              <Button
                variant="primary"
                onClick={() => navigate(`${ROOT}/${pack.id}/test`)}
              >
                <FlaskConical size={16} />
                Testar pacote
              </Button>
            </div>
          </header>
          <div
            className={`rp-editor-layout ${activeSection === "sheet" ? "rp-canvas-layout" : ""}`}
          >
            <nav className="rp-editor-nav" aria-label="Editor do pacote">
              {SECTIONS.filter((s) =>
                ["sheet", "overview", "versions"].includes(s.id),
              )
                .sort((a, b) =>
                  a.id === "sheet" ? -1 : b.id === "sheet" ? 1 : 0,
                )
                .map((s) => (
                  <Link
                    key={s.id}
                    to={`${ROOT}/${pack.id}/${s.id}`}
                    aria-current={activeSection === s.id ? "page" : undefined}
                  >
                    <s.icon size={17} />
                    {s.id === "sheet" ? "Editor da ficha" : s.label}
                  </Link>
                ))}
              <details
                className="rp-advanced-nav"
                open={
                  !["sheet", "overview", "versions"].includes(activeSection)
                }
              >
                <summary>Regras avançadas</summary>
                {SECTIONS.filter(
                  (s) => !["sheet", "overview", "versions"].includes(s.id),
                ).map((s) => (
                  <Link
                    key={s.id}
                    to={`${ROOT}/${pack.id}/${s.id}`}
                    aria-current={activeSection === s.id ? "page" : undefined}
                  >
                    <s.icon size={16} />
                    {s.label}
                  </Link>
                ))}
              </details>
            </nav>
            <main className="rp-editor-content">
              <fieldset disabled={!library.canEdit} className="rp-storage-guard">
                <PackageEditor
                  key={`${pack.id}:${activeSection}`}
                  pack={pack}
                  section={activeSection}
                  update={update}
                  onRelease={(version) => {
                    try {
                      const next = releasePackage(pack, version);
                      if (
                        persist(
                          (current) => current.map((p) => (p.id === pack.id ? next : p)),
                        )
                      ) {
                        setNotice(
                          `Versão ${version} preparada. Acompanhe o salvamento acima. O rascunho continua editável.`,
                        );
                        return true;
                      }
                    } catch (e) {
                      setMessage(errorMessage(e));
                    }
                    return false;
                  }}
                  onDuplicate={() => duplicate(pack)}
                  onDelete={() => remove(pack)}
                />
              </fieldset>
            </main>
          </div>
        </>
      )}
      {creating && (
        <CreatePackageDialog
          onClose={() => setCreating(false)}
          onCreate={create}
        />
      )}
    </div>
  );
}

function TemplateCard({
  name,
  description,
  icon,
  onClick,
  disabled,
}: {
  name: string;
  description: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="rp-template"
      onClick={onClick}
    >
      <span className="rp-template-icon">{icon}</span>
      <span>
        <strong>{name}</strong>
        <span>{description}</span>
      </span>
      <Plus size={18} />
    </button>
  );
}
function CreatePackageDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (t: TemplateKind | "five-e") => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="rp-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="rp-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rp-create-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Tab") {
            const elements = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not([disabled])",
              ),
            );
            const first = elements[0],
              last = elements.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            }
            if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <div className="rp-section-heading">
          <div>
            <div className="rp-eyebrow">NOVO PACOTE</div>
            <h2 id="rp-create-title">Como você quer começar?</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            autoFocus
            aria-label="Fechar criação de pacote"
            onClick={onClose}
          >
            <X size={21} />
          </button>
        </div>
        <p>Todos os modelos podem ser personalizados depois.</p>
        <div className="rp-stack">
          <TemplateCard
            name="Ficha de fantasia 5e"
            description="A estrutura completa de abas da ficha atual, com listas e regras editáveis."
            icon={<LayoutTemplate />}
            onClick={() => onCreate("five-e")}
          />
          <TemplateCard
            name="Começar do zero"
            description="Uma estrutura aberta para suas próprias ideias."
            icon={<WandSparkles />}
            onClick={() => onCreate("blank")}
          />
          <TemplateCard
            name="Usar modelo d20"
            description="Atributos, fórmulas e uma ação de exemplo."
            icon={<Dices />}
            onClick={() => onCreate("d20")}
          />
          <TemplateCard
            name="Usar reserva de d6"
            description="Um exemplo com contagem de sucessos."
            icon={<Sparkles />}
            onClick={() => onCreate("pool")}
          />
        </div>
      </section>
    </div>
  );
}

function PackageEditor({
  pack,
  section,
  update,
  onRelease,
  onDuplicate,
  onDelete,
}: {
  pack: RulePackage;
  section: Section;
  update: (d: PackageDefinition) => void;
  onRelease: (v: string) => boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const d = pack.draft;
  const [version, setVersion] = useState(() => {
    const latest = pack.releases.at(-1)?.version;
    if (!latest) return "1.0.0";
    const parts = latest.split(".");
    return `${parts[0]}.${parts[1]}.${Number(parts[2]) + 1}`;
  });
  function patch(next: Partial<PackageDefinition>) {
    update({ ...d, ...next });
  }
  const issues = validatePackage(d);

  if (section === "sheet")
    return (
      <>
        <SectionHeading
          title="Editor da ficha"
          description="Comece pelo quadro. Adicione componentes e ajuste aparência e regras no mesmo lugar."
        />
        <SheetComposer definition={d} onChange={update} />
      </>
    );
  if (section === "test")
    return (
      <>
        <SectionHeading
          title="Laboratório de regras"
          description="Use a ficha de jogo montada pelo pacote. A configuração e os resultados pertencem somente à entidade de teste."
        />
        <PackageTestBench key={pack.id} definition={d} />
      </>
    );
  if (section === "overview")
    return (
      <>
        <SectionHeading
          title="A identidade do seu pacote"
          description="Defina a proposta, o tipo de pacote e os conceitos que ele apresenta."
        />
        <div className="rp-panel rp-form-grid">
          <Field label="Nome do pacote">
            <input
              value={d.name}
              onChange={(e) => patch({ name: e.target.value })}
              maxLength={150}
            />
          </Field>
          <Field label="Tipo">
            <Select
              value={d.kind}
              onChange={(e) =>
                patch({ kind: e.target.value as PackageDefinition["kind"] })
              }
            >
              {Object.entries(PACKAGE_KIND_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Descrição" wide>
            <textarea
              value={d.description}
              placeholder="Que experiência este conjunto de regras oferece?"
              onChange={(e) => patch({ description: e.target.value })}
            />
          </Field>
          <Field label="Autoria">
            <input
              value={d.author}
              onChange={(e) => patch({ author: e.target.value })}
            />
          </Field>
          <Field label="Nome da entidade principal">
            <input
              value={d.entityName}
              placeholder="Personagem, investigador, nave…"
              onChange={(e) => patch({ entityName: e.target.value })}
            />
          </Field>
          <Field
            label="Dependências e compatibilidade"
            wide
            hint="Registro descritivo nesta versão. A instalação e a resolução de dependências serão implementadas depois."
          >
            <textarea
              value={d.dependencies}
              placeholder="Ex.: requer o pacote de fantasia, versão 1.x."
              onChange={(e) => patch({ dependencies: e.target.value })}
            />
          </Field>
        </div>
        <div className="rp-summary-grid">
          {[
            [d.fields.length, "campos"],
            [d.resources.length, "recursos"],
            [d.rolls.length, "rolagens"],
            [d.actions.length, "ações"],
          ].map(([n, label]) => (
            <div key={label}>
              <strong>{n}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <ValidationSummary issues={issues} />
        <div className="rp-toolbar">
          <Button onClick={onDuplicate}>
            <Copy size={16} />
            Duplicar pacote
          </Button>
          <Button variant="ghost" onClick={onDelete}>
            <Trash2 size={16} />
            Excluir pacote
          </Button>
        </div>
      </>
    );
  if (section === "structure")
    return (
      <>
        <SectionHeading
          title="Os conceitos da ficha"
          description="Crie campos independentes de qualquer sistema. Fórmulas podem consultar field.identificador e resource.identificador.current."
        />
        <RecordList
          entries={d.fields}
          onChange={(fields) => patch({ fields })}
          create={() =>
            ({
              id: `campo_${d.fields.length + 1}_${newRuleId().slice(0, 4)}`,
              name: "Novo campo",
              type: "number",
              initial: 0,
              formula: "",
              section: "Geral",
            }) satisfies RuleField
          }
          addLabel="Adicionar campo"
          render={(f, change) => (
            <>
              <Field label="Nome">
                <input
                  value={f.name}
                  onChange={(e) => change({ ...f, name: e.target.value })}
                />
              </Field>
              <Field label="Identificador">
                <input
                  value={f.id}
                  onChange={(e) => change({ ...f, id: e.target.value })}
                />
              </Field>
              <Field label="Tipo">
                <Select
                  value={f.type}
                  onChange={(e) => {
                    const type = e.target.value as RuleField["type"];
                    change({
                      ...f,
                      type,
                      initial:
                        type === "boolean" ? false : type === "text" ? "" : 0,
                    });
                  }}
                >
                  <option value="number">Número</option>
                  <option value="text">Texto</option>
                  <option value="boolean">Sim / não</option>
                  <option value="formula">Calculado por fórmula</option>
                </Select>
              </Field>
              <Field label="Seção da ficha">
                <input
                  value={f.section}
                  onChange={(e) => change({ ...f, section: e.target.value })}
                />
              </Field>
              <Field
                wide
                label={f.type === "formula" ? "Fórmula" : "Valor inicial"}
              >
                {f.type === "formula" ? (
                  <input
                    className="rp-code"
                    value={f.formula}
                    placeholder="floor((field.forca - 10) / 2)"
                    onChange={(e) => change({ ...f, formula: e.target.value })}
                  />
                ) : f.type === "boolean" ? (
                  <Select
                    value={String(f.initial)}
                    onChange={(e) =>
                      change({ ...f, initial: e.target.value === "true" })
                    }
                  >
                    <option value="false">Não</option>
                    <option value="true">Sim</option>
                  </Select>
                ) : (
                  <input
                    type={f.type === "number" ? "number" : "text"}
                    value={String(f.initial)}
                    onChange={(e) =>
                      change({
                        ...f,
                        initial:
                          f.type === "number"
                            ? Number(e.target.value)
                            : e.target.value,
                      })
                    }
                  />
                )}
              </Field>
            </>
          )}
        />
        <ValidationSummary issues={issues} />
      </>
    );
  if (section === "resources")
    return (
      <>
        <SectionHeading
          title="O que sua mesa acompanha"
          description="Vida, mana, estresse ou cargas. Defina o limite e experimente o consumo e a recuperação no laboratório."
        />
        <RecordList
          entries={d.resources}
          onChange={(resources) => patch({ resources })}
          create={() =>
            ({
              id: `recurso_${newRuleId().slice(0, 8)}`,
              name: "Novo recurso",
              maximum: 6,
              recovery: "none",
            }) satisfies RuleResource
          }
          addLabel="Adicionar recurso"
          render={(r, change) => (
            <>
              <Field label="Nome">
                <input
                  value={r.name}
                  onChange={(e) => change({ ...r, name: e.target.value })}
                />
              </Field>
              <Field label="Identificador">
                <input
                  value={r.id}
                  onChange={(e) => change({ ...r, id: e.target.value })}
                />
              </Field>
              <Field label="Valor máximo">
                <input
                  type="number"
                  min="0"
                  value={r.maximum}
                  onChange={(e) =>
                    change({ ...r, maximum: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="Recuperar até o máximo">
                <Select
                  value={r.recovery}
                  onChange={(e) =>
                    change({
                      ...r,
                      recovery: e.target.value as RuleResource["recovery"],
                    })
                  }
                >
                  <option value="none">Somente manualmente</option>
                  <option value="rest">Ao descansar</option>
                  <option value="round">Ao encerrar uma rodada</option>
                </Select>
              </Field>
              <Field
                label="Fórmula do máximo (opcional)"
                wide
                hint="Quando preenchida, substitui o máximo fixo e acompanha os campos da entidade."
              >
                <input
                  value={r.maximumFormula ?? ""}
                  placeholder="Ex.: field.pv_max_calculados"
                  onChange={(e) =>
                    change({
                      ...r,
                      maximumFormula: e.target.value || undefined,
                    })
                  }
                />
              </Field>
              <Field label="Quando o máximo mudar">
                <Select
                  value={r.resize ?? "preserveCurrent"}
                  onChange={(e) =>
                    change({
                      ...r,
                      resize: e.target.value as RuleResource["resize"],
                    })
                  }
                >
                  <option value="preserveCurrent">Preservar valor atual</option>
                  <option value="preserveSpent">
                    Preservar quantidade gasta
                  </option>
                </Select>
              </Field>
            </>
          )}
        />
        <ValidationSummary issues={issues} />
      </>
    );
  if (section === "rolls")
    return (
      <>
        <SectionHeading
          title="Como o jogo resolve incertezas"
          description="Configure os dados e a leitura do resultado. Quantidade e modificador aceitam fórmulas com os campos da ficha."
        />
        <RecordList
          entries={d.rolls}
          onChange={(rolls) => patch({ rolls })}
          create={() =>
            ({
              id: `rolagem_${newRuleId().slice(0, 8)}`,
              name: "Novo teste",
              count: "1",
              sides: 20,
              modifier: "0",
              mode: "sum",
              target: 5,
              difficulty: 10,
            }) satisfies RuleRoll
          }
          addLabel="Adicionar rolagem"
          render={(r, change) => (
            <>
              <Field label="Nome">
                <input
                  value={r.name}
                  onChange={(e) => change({ ...r, name: e.target.value })}
                />
              </Field>
              <Field label="Quantidade de dados ou fórmula">
                <input
                  className="rp-code"
                  value={r.count}
                  onChange={(e) => change({ ...r, count: e.target.value })}
                />
              </Field>
              <Field label="Faces do dado">
                <input
                  type="number"
                  min="2"
                  max="1000"
                  value={r.sides}
                  onChange={(e) =>
                    change({ ...r, sides: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="Interpretação">
                <Select
                  value={r.mode}
                  onChange={(e) =>
                    change({ ...r, mode: e.target.value as RuleRoll["mode"] })
                  }
                >
                  <option value="sum">Somar os dados</option>
                  <option value="highest">Manter o maior</option>
                  <option value="lowest">Manter o menor</option>
                  <option value="successes">Contar sucessos</option>
                </Select>
              </Field>
              <Field label="Modificador ou fórmula">
                <input
                  className="rp-code"
                  value={r.modifier}
                  onChange={(e) => change({ ...r, modifier: e.target.value })}
                />
              </Field>
              <Field label="Dificuldade">
                <input
                  type="number"
                  value={r.difficulty}
                  onChange={(e) =>
                    change({ ...r, difficulty: Number(e.target.value) })
                  }
                />
              </Field>
              {r.mode === "successes" && (
                <Field label="Cada dado é um sucesso a partir de">
                  <input
                    type="number"
                    min="1"
                    max={r.sides}
                    value={r.target}
                    onChange={(e) =>
                      change({ ...r, target: Number(e.target.value) })
                    }
                  />
                </Field>
              )}
            </>
          )}
        />
        <ValidationSummary issues={issues} />
      </>
    );
  if (section === "actions")
    return (
      <>
        <SectionHeading
          title="Das regras para a mesa"
          description="Conecte uma rolagem ao consumo de um recurso. Use a ficha de teste para executar a ação completa."
        />
        <RecordList
          entries={d.actions}
          onChange={(actions) => patch({ actions })}
          create={() =>
            ({
              id: `acao_${newRuleId().slice(0, 8)}`,
              name: "Nova ação",
              rollId: d.rolls[0]?.id ?? "",
              resourceId: "",
              cost: 0,
              description: "",
            }) satisfies RuleAction
          }
          addLabel="Adicionar ação"
          render={(a, change) => (
            <>
              <Field label="Nome">
                <input
                  value={a.name}
                  onChange={(e) => change({ ...a, name: e.target.value })}
                />
              </Field>
              <Field label="Rolagem">
                <Select
                  value={a.rollId}
                  onChange={(e) => change({ ...a, rollId: e.target.value })}
                >
                  <option value="">Sem rolagem</option>
                  {d.rolls.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Recurso consumido">
                <Select
                  value={a.resourceId}
                  onChange={(e) => change({ ...a, resourceId: e.target.value })}
                >
                  <option value="">Sem custo de recurso</option>
                  {d.resources.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Custo">
                <input
                  type="number"
                  min="0"
                  value={a.cost}
                  onChange={(e) =>
                    change({ ...a, cost: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="Descrição" wide>
                <textarea
                  value={a.description}
                  onChange={(e) =>
                    change({ ...a, description: e.target.value })
                  }
                />
              </Field>
            </>
          )}
        />
        <ValidationSummary issues={issues} />
      </>
    );
  if (section === "progression")
    return (
      <>
        <SectionHeading
          title="Como os personagens avançam"
          description="Registre marcos e benefícios. Neste protótipo, a progressão é uma referência para o jogador; ainda não aplica alterações automaticamente."
        />
        <RecordList
          entries={d.advances}
          onChange={(advances) => patch({ advances })}
          create={() =>
            ({
              id: newRuleId(),
              level: d.advances.length + 1,
              name: "Novo avanço",
              description: "",
            }) satisfies RuleAdvance
          }
          addLabel="Adicionar avanço"
          render={(a, change) => (
            <>
              <Field label="Marco ou nível">
                <input
                  type="number"
                  min="1"
                  value={a.level}
                  onChange={(e) =>
                    change({ ...a, level: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="Nome">
                <input
                  value={a.name}
                  onChange={(e) => change({ ...a, name: e.target.value })}
                />
              </Field>
              <Field label="Benefícios e escolhas" wide>
                <textarea
                  value={a.description}
                  onChange={(e) =>
                    change({ ...a, description: e.target.value })
                  }
                />
              </Field>
            </>
          )}
        />
      </>
    );
  if (section === "content")
    return (
      <>
        <SectionHeading
          title="Uma biblioteca para o seu jogo"
          description="Organize referências de habilidades, equipamentos, condições ou criaturas. Os registros são descritivos nesta primeira versão."
        />
        <RecordList
          entries={d.content}
          onChange={(content) => patch({ content })}
          create={() =>
            ({
              id: newRuleId(),
              name: "Novo conteúdo",
              category: "Habilidade",
              description: "",
            }) satisfies RuleContent
          }
          addLabel="Adicionar conteúdo"
          render={(c, change) => (
            <>
              <Field label="Nome">
                <input
                  value={c.name}
                  onChange={(e) => change({ ...c, name: e.target.value })}
                />
              </Field>
              <Field label="Categoria">
                <input
                  value={c.category}
                  placeholder="Item, condição, criatura…"
                  onChange={(e) => change({ ...c, category: e.target.value })}
                />
              </Field>
              <Field label="Descrição" wide>
                <textarea
                  value={c.description}
                  onChange={(e) =>
                    change({ ...c, description: e.target.value })
                  }
                />
              </Field>
            </>
          )}
        />
      </>
    );
  return (
    <>
      <SectionHeading
        title="Versões e autoria"
        description="Crie uma versão local imutável do rascunho. A publicação pública e o marketplace virão em outra etapa."
      />
      <div className="rp-panel rp-form-grid">
        <Field label="Licença">
          <input
            value={d.license}
            placeholder="Ex.: CC BY 4.0 ou licença própria"
            onChange={(e) => patch({ license: e.target.value })}
          />
        </Field>
        <Field label="Autoria">
          <input
            value={d.author}
            onChange={(e) => patch({ author: e.target.value })}
          />
        </Field>
        <Field
          wide
          label="Créditos, fontes e permissões"
          hint="Identifique também as licenças de textos, imagens e outros componentes quando forem diferentes."
        >
          <textarea
            value={d.credits}
            onChange={(e) => patch({ credits: e.target.value })}
          />
        </Field>
      </div>
      <ValidationSummary issues={issues} />
      <div className="rp-panel">
        <h3>Criar versão local</h3>
        <p>
          O rascunho permanece editável. Versões criadas preservam as regras
          daquele momento.
        </p>
        <div className="rp-release-form">
          <Field label="Número da versão">
            <input
              value={version}
              placeholder="1.0.0"
              onChange={(e) => setVersion(e.target.value)}
            />
          </Field>
          <Button
            variant="primary"
            disabled={issues.length > 0}
            onClick={() => {
              if (onRelease(version)) {
                const parts = version.split(".");
                setVersion(`${parts[0]}.${parts[1]}.${Number(parts[2]) + 1}`);
              }
            }}
          >
            <CheckCircle2 size={16} />
            Criar versão
          </Button>
        </div>
      </div>
      <div className="rp-stack">
        {[...pack.releases].reverse().map((r) => (
          <article className="rp-version" key={r.version}>
            <div>
              <strong>v{r.version}</strong>
              <p>
                {new Date(r.createdAt).toLocaleString("pt-BR")} ·{" "}
                {r.definition.fields.length} campos ·{" "}
                {r.definition.actions.length} ações
              </p>
            </div>
            <Button onClick={() => download(r.definition, r.version)}>
              <Download size={16} />
              Exportar esta versão
            </Button>
          </article>
        ))}
        {!pack.releases.length && (
          <p className="rp-muted">
            Nenhuma versão criada. Seu trabalho está salvo como rascunho.
          </p>
        )}
      </div>
    </>
  );
}

export function SectionHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rp-section-heading">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}
export function Field({
  label,
  hint,
  wide,
  children,
}: {
  label: string;
  hint?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`rp-field${wide ? " rp-wide" : ""}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
function RecordList<T extends { id: string; name: string }>({
  entries,
  onChange,
  create,
  addLabel,
  render,
}: {
  entries: T[];
  onChange: (items: T[]) => void;
  create: () => T;
  addLabel: string;
  render: (item: T, change: (item: T) => void) => ReactNode;
}) {
  // Index keys keep an editable identifier from unmounting its own input.
  return (
    <div className="rp-stack">
      {entries.map((entry, index) => (
        <article className="rp-panel" key={index}>
          <div className="rp-record-heading">
            <h3>{entry.name || "Sem nome"}</h3>
            <div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Mover ${entry.name} para cima`}
                disabled={index === 0}
                onClick={() => {
                  const next = [...entries];
                  [next[index - 1], next[index]] = [
                    next[index],
                    next[index - 1],
                  ];
                  onChange(next);
                }}
              >
                <ArrowUp size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Mover ${entry.name} para baixo`}
                disabled={index === entries.length - 1}
                onClick={() => {
                  const next = [...entries];
                  [next[index + 1], next[index]] = [
                    next[index],
                    next[index + 1],
                  ];
                  onChange(next);
                }}
              >
                <ArrowDown size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remover ${entry.name}`}
                onClick={() => {
                  if (
                    window.confirm(
                      `Remover “${entry.name}”? Referências em outras regras precisarão ser ajustadas.`,
                    )
                  )
                    onChange(entries.filter((_, i) => i !== index));
                }}
              >
                <Trash2 size={16} />
              </Button>
            </div>
          </div>
          <div className="rp-form-grid">
            {render(entry, (item) =>
              onChange(entries.map((old, i) => (i === index ? item : old))),
            )}
          </div>
        </article>
      ))}
      {!entries.length && (
        <div className="rp-inline-empty">
          <SlidersHorizontal size={24} />
          <p>Nenhum registro por enquanto. Adicione o primeiro para começar.</p>
        </div>
      )}
      <Button
        onClick={() => onChange([...entries, create()])}
        disabled={entries.length >= 200}
      >
        <Plus size={16} />
        {addLabel}
      </Button>
    </div>
  );
}
function ValidationSummary({ issues }: { issues: string[] }) {
  return (
    <div
      className={
        issues.length ? "rp-validation rp-validation-warning" : "rp-validation"
      }
      role="status"
    >
      {issues.length ? (
        <>
          <Settings2 size={18} />
          <div>
            <strong>
              {issues.length}{" "}
              {issues.length === 1
                ? "ajuste antes de criar uma versão"
                : "ajustes antes de criar uma versão"}
            </strong>
            <ul>
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        </>
      ) : (
        <>
          <CheckCircle2 size={18} />
          <span>
            Estrutura válida para os recursos disponíveis no protótipo.
          </span>
        </>
      )}
    </div>
  );
}
function download(definition: PackageDefinition, version?: string) {
  const blob = new Blob([exportPackageFile(definition)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob),
    anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${
    definition.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .toLowerCase() || "pacote"
  }${version ? `-v${version}` : ""}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
