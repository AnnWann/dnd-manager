import {
  createRulePackage,
  newRuleId,
  type PackageDefinition,
  type PackageFile,
  type RulePackage,
} from "./model.ts";
import { validatePackage } from "./runtime.ts";
import { parseRuleSheet } from "./sheetValidation.ts";
import { parseCollections } from "./collections.ts";

export const packageStorageKey = (ownerId: string) =>
  `rpg.rule-packages.prototype.v1:${encodeURIComponent(ownerId)}`;
export const MAX_PACKAGE_FILE_BYTES = 2_000_000;

/** Validate untrusted imports before they reach editors or the expression parser. */
export function parsePackageDefinition(value: unknown): PackageDefinition {
  const fail = () => {
    throw new Error(
      "O arquivo contém uma definição de pacote inválida ou não suportada.",
    );
  };
  if (!value || typeof value !== "object" || Array.isArray(value))
    return fail();
  const d = value as Record<string, unknown>;
  const text = (v: unknown) => typeof v === "string" && v.length <= 20_000;
  for (const key of [
    "name",
    "description",
    "author",
    "license",
    "credits",
    "dependencies",
    "entityName",
  ])
    if (!text(d[key])) fail();
  if (!["system", "extension", "content"].includes(String(d.kind))) fail();
  for (const key of [
    "fields",
    "resources",
    "rolls",
    "actions",
    "content",
    "advances",
  ]) {
    if (!Array.isArray(d[key]) || (d[key] as unknown[]).length > 200) fail();
    for (const item of d[key] as unknown[]) {
      if (
        !item ||
        typeof item !== "object" ||
        !text((item as Record<string, unknown>).id) ||
        !text((item as Record<string, unknown>).name)
      )
        fail();
    }
  }
  const candidate = d as unknown as PackageDefinition;
  if (candidate.collections !== undefined)
    parseCollections(candidate.collections);
  for (const f of candidate.fields) {
    if (
      !["number", "text", "boolean", "formula"].includes(f.type) ||
      !text(f.formula) ||
      !text(f.section)
    )
      fail();
    if (f.type === "number" || f.type === "formula") {
      if (typeof f.initial !== "number" || !Number.isFinite(f.initial)) fail();
    } else if (f.type === "boolean") {
      if (typeof f.initial !== "boolean") fail();
    } else if (!text(f.initial)) fail();
  }
  for (const r of candidate.resources) {
    if (
      !Number.isFinite(r.maximum) ||
      !["none", "rest", "round"].includes(r.recovery)
    )
      fail();
    if (r.maximumFormula !== undefined && !text(r.maximumFormula)) fail();
    if (
      r.resize !== undefined &&
      !["preserveCurrent", "preserveSpent"].includes(r.resize)
    )
      fail();
  }
  for (const r of candidate.rolls) {
    if (
      !text(r.count) ||
      !text(r.modifier) ||
      !["sum", "highest", "lowest", "successes"].includes(r.mode) ||
      !Number.isFinite(r.sides) ||
      !Number.isFinite(r.target) ||
      !Number.isFinite(r.difficulty)
    )
      fail();
    if (
      r.resultKind !== undefined &&
      !["check", "value"].includes(r.resultKind)
    )
      fail();
    if (r.alternatives !== undefined) {
      if (!Array.isArray(r.alternatives) || r.alternatives.length > 10) fail();
      for (const variant of r.alternatives)
        if (
          !variant ||
          !text(variant.id) ||
          !text(variant.label) ||
          !text(variant.rollId)
        )
          fail();
    }
  }
  for (const a of candidate.actions)
    if (
      !text(a.rollId) ||
      !text(a.resourceId) ||
      !text(a.description) ||
      !Number.isFinite(a.cost)
    )
      fail();
  for (const c of candidate.content)
    if (!text(c.category) || !text(c.description)) fail();
  for (const a of candidate.advances)
    if (!Number.isFinite(a.level) || !text(a.description)) fail();
  if (candidate.sheet !== undefined) parseRuleSheet(candidate.sheet);
  return structuredClone(candidate);
}

export function importPackageFile(raw: string): RulePackage {
  if (new TextEncoder().encode(raw).length > MAX_PACKAGE_FILE_BYTES)
    throw new Error("O arquivo deve ter no máximo 2 MB.");
  let parsed: Partial<PackageFile>;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("O arquivo não é um JSON válido.");
  }
  if (
    !parsed ||
    parsed.format !== "rpg.rule-package" ||
    parsed.schemaVersion !== 1
  )
    throw new Error(
      "Formato não reconhecido. Importe um pacote exportado por este estúdio.",
    );
  const definition = parsePackageDefinition(parsed.definition);
  return {
    ...createRulePackage("blank", definition.author),
    draft: definition,
  };
}

export function exportPackageFile(definition: PackageDefinition): string {
  return JSON.stringify(
    {
      format: "rpg.rule-package",
      schemaVersion: 1,
      definition,
    } satisfies PackageFile,
    null,
    2,
  );
}

export function loadPackages(
  storage: Pick<Storage, "getItem">,
  ownerId: string,
): RulePackage[] {
  const raw = storage.getItem(packageStorageKey(ownerId));
  if (!raw) return [];
  return parseStoredPackages(JSON.parse(raw));
}

/** Shared by legacy migration and IndexedDB; reject unreadable snapshots. */
export function parseStoredPackages(value: unknown): RulePackage[] {
  const parsed = value as {
    schemaVersion: number;
    packages: RulePackage[];
  };
  if (
    !parsed ||
    parsed.schemaVersion !== 1 ||
    !Array.isArray(parsed.packages) ||
    parsed.packages.length > 100
  )
    throw new Error(
      "Os pacotes locais não puderam ser carregados. Os dados originais foram preservados.",
    );
  const ids = new Set<string>();
  return parsed.packages.map((p) => {
    if (
      !p ||
      typeof p.id !== "string" ||
      ids.has(p.id) ||
      typeof p.updatedAt !== "string" ||
      !Array.isArray(p.releases) ||
      p.releases.length > 100
    )
      throw new Error(
        "Dados locais inválidos. Os dados originais foram preservados.",
      );
    ids.add(p.id);
    return {
      id: p.id,
      updatedAt: p.updatedAt,
      draft: parsePackageDefinition(p.draft),
      releases: p.releases.map((r) => {
        if (
          !r ||
          typeof r.version !== "string" ||
          typeof r.createdAt !== "string"
        )
          throw new Error("Versão local inválida.");
        return {
          version: r.version,
          createdAt: r.createdAt,
          definition: parsePackageDefinition(r.definition),
        };
      }),
    };
  });
}

export function savePackages(
  storage: Pick<Storage, "setItem">,
  ownerId: string,
  packages: RulePackage[],
) {
  if (packages.length > 100)
    throw new Error("O protótipo permite até 100 pacotes neste navegador.");
  for (const pack of packages) {
    // Accept unfinished rules, but never persist a shape the loader cannot read.
    parsePackageDefinition(pack.draft);
    for (const release of pack.releases)
      parsePackageDefinition(release.definition);
  }
  // Propagate quota/security failures; the UI must never claim a failed save succeeded.
  storage.setItem(
    packageStorageKey(ownerId),
    JSON.stringify({ schemaVersion: 1, packages }),
  );
}

export function releasePackage(
  pack: RulePackage,
  version: string,
): RulePackage {
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("Use uma versão como 1.0.0.");
  if (pack.releases.length >= 100)
    throw new Error("O protótipo permite até 100 versões por pacote.");
  if (pack.releases.some((r) => r.version === version))
    throw new Error("Esta versão já existe. Escolha um novo número.");
  const latest = pack.releases.at(-1)?.version;
  if (latest && compareVersions(version, latest) <= 0)
    throw new Error("A nova versão precisa ser maior que a anterior.");
  const issues = validatePackage(pack.draft);
  if (issues.length) throw new Error(issues[0]);
  const now = new Date().toISOString();
  return {
    ...pack,
    updatedAt: now,
    releases: [
      ...pack.releases,
      { version, createdAt: now, definition: structuredClone(pack.draft) },
    ],
  };
}

function compareVersions(a: string, b: string) {
  const aa = a.split(".").map(Number),
    bb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (aa[i] !== bb[i]) return aa[i] - bb[i];
  return 0;
}

export function duplicatePackage(pack: RulePackage): RulePackage {
  return {
    id: newRuleId(),
    updatedAt: new Date().toISOString(),
    draft: {
      ...structuredClone(pack.draft),
      name: `${pack.draft.name} (cópia)`,
    },
    releases: [],
  };
}
