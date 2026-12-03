import type { RulePackage } from "./model.ts";
import { loadPackages, packageStorageKey, parseStoredPackages } from "./persistence.ts";

export interface PackageLibrary {
  packages: RulePackage[];
  revision: number;
}

export interface PackageRepository {
  load(ownerId: string): Promise<PackageLibrary>;
  save(ownerId: string, packages: RulePackage[], revision: number): Promise<PackageLibrary>;
  recoverLegacy(ownerId: string): RulePackage[];
}

const DATABASE = "rpg-rule-packages";
const STORE = "libraries";

function parseLibrary(value: unknown): PackageLibrary {
  const record = value as PackageLibrary;
  if (!Number.isSafeInteger(record?.revision) || record.revision < 1)
    throw new Error("Os pacotes locais não puderam ser carregados. Os dados originais foram preservados.");
  return { packages: parseStoredPackages(value), revision: record.revision };
}

/** One atomic snapshot per owner, outside localStorage's small string quota. */
export class IndexedPackageRepository implements PackageRepository {
  private database?: Promise<IDBDatabase>;
  private factory: () => IDBFactory;
  private legacy: () => Pick<Storage, "getItem" | "removeItem">;

  constructor(
    factory: () => IDBFactory = () => window.indexedDB,
    legacy: () => Pick<Storage, "getItem" | "removeItem"> = () => window.localStorage,
  ) {
    this.factory = factory;
    this.legacy = legacy;
  }

  private open(): Promise<IDBDatabase> {
    if (this.database) return this.database;
    this.database = new Promise<IDBDatabase>((resolve, reject) => {
      const factory = this.factory();
      if (!factory) throw new Error("O armazenamento de pacotes não está disponível neste navegador.");
      const request = factory.open(DATABASE, 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Feche as outras abas deste aplicativo e tente carregar os pacotes novamente."));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); this.database = undefined; };
        db.onclose = () => { this.database = undefined; };
        resolve(db);
      };
    }).catch((error) => { this.database = undefined; throw error; });
    return this.database;
  }

  recoverLegacy(ownerId: string): RulePackage[] {
    return loadPackages(this.legacy(), ownerId);
  }

  async load(ownerId: string): Promise<PackageLibrary> {
    const db = await this.open();
    const existing = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(ownerId);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
    if (existing !== undefined) return parseLibrary(existing);

    // Read/validate the original before starting migration. Never clear it on failure.
    const legacy = this.legacy();
    const key = packageStorageKey(ownerId);
    const original = legacy.getItem(key);
    const packages = original ? parseStoredPackages(JSON.parse(original)) : [];
    let migrated = false;
    const library = await new Promise<PackageLibrary>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const read = store.get(ownerId);
      let result: PackageLibrary;
      let failure: unknown;
      read.onsuccess = () => {
        try {
          if (read.result !== undefined) result = parseLibrary(read.result);
          else {
            result = { packages, revision: 1 };
            store.put({ schemaVersion: 1, ...result }, ownerId);
            migrated = true;
          }
        } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error);
    });
    if (migrated && original) {
      try {
        // Only the migrated key, only after commit, and only if it hasn't changed.
        if (legacy.getItem(key) === original) legacy.removeItem(key);
      } catch { /* Keeping an extra legacy copy is safe. */ }
    }
    return library;
  }

  async save(ownerId: string, packages: RulePackage[], revision: number): Promise<PackageLibrary> {
    const validated = parseStoredPackages({ schemaVersion: 1, packages });
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const read = store.get(ownerId);
      const next = { packages: validated, revision: revision + 1 };
      let failure: unknown;
      read.onsuccess = () => {
        try {
          const actual = read.result === undefined ? 0 : parseLibrary(read.result).revision;
          if (actual !== revision)
            throw new Error("Os pacotes foram alterados em outra aba. Exporte suas alterações antes de recarregar esta página.");
          store.put({ schemaVersion: 1, ...next }, ownerId);
        } catch (error) { failure = error; tx.abort(); }
      };
      // A successful request alone does not mean the transaction was committed.
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(failure ?? tx.error);
    });
  }

  async close() {
    const pending = this.database;
    this.database = undefined;
    if (pending) (await pending).close();
  }
}

export function packageStorageError(error: unknown): string {
  if (error instanceof Error) {
    if (["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"].includes(error.name))
      return "O navegador está sem espaço disponível. Suas alterações continuam nesta tela; exporte uma cópia e tente salvar novamente.";
    if (error.name === "SecurityError")
      return "O navegador bloqueou o armazenamento local. Permita o armazenamento deste site e tente novamente.";
    if (error.name === "AbortError")
      return "A gravação foi interrompida. Suas alterações continuam nesta tela; tente salvar novamente.";
    return error.message;
  }
  return "O armazenamento local não respondeu. Tente novamente.";
}
