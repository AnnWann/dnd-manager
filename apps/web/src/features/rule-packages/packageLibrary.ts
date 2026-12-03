import type { RulePackage } from "./model.ts";
import { parseStoredPackages } from "./persistence.ts";
import { packageStorageError, type PackageRepository } from "./packageStorage.ts";

export interface LibraryState {
  packages: RulePackage[];
  status: "loading" | "saved" | "pending" | "saving" | "error";
  error: string;
  canEdit: boolean;
  unsaved: boolean;
}

/** Retains edits independently of React mounts and serializes asynchronous saves. */
export class PackageLibrarySession {
  private repository: PackageRepository;
  private ownerId: string;
  private listeners = new Set<() => void>();
  private state: LibraryState = { packages: [], status: "loading", error: "", canEdit: false, unsaved: false };
  private initialization?: Promise<void>;
  private writing?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private generation = 0;
  private savedGeneration = 0;

  constructor(repository: PackageRepository, ownerId: string) {
    this.repository = repository;
    this.ownerId = ownerId;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(patch: Partial<LibraryState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  initialize = (): Promise<void> => {
    if (this.initialization) return this.initialization;
    this.publish({ status: "loading", error: "" });
    this.initialization = this.repository.load(this.ownerId).then((library) => {
      this.revision = library.revision;
      this.publish({ packages: library.packages, canEdit: true, status: "saved", error: "", unsaved: false });
    }).catch((error) => {
      let packages = this.state.packages;
      try { packages = this.repository.recoverLegacy(this.ownerId); } catch { /* Preserve any readable state. */ }
      this.publish({ packages, canEdit: false, status: "error", error: packageStorageError(error) });
      this.initialization = undefined;
    });
    return this.initialization;
  };

  edit = (change: RulePackage[] | ((current: RulePackage[]) => RulePackage[])): boolean => {
    if (!this.state.canEdit) return false;
    const packages = typeof change === "function" ? change(this.state.packages) : change;
    // Validate before accepting an edit; tolerate unfinished mechanics, not unreadable data.
    const validated = parseStoredPackages({ schemaVersion: 1, packages });
    this.generation++;
    this.publish({ packages: validated, unsaved: true, status: "pending" });
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, 400);
    return true;
  };

  flush = (): Promise<void> => {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (this.writing) return this.writing;
    if (!this.state.canEdit || !this.state.unsaved) return Promise.resolve();
    this.writing = this.drain().finally(() => { this.writing = undefined; });
    return this.writing;
  };

  private async drain() {
    try {
      while (this.savedGeneration < this.generation) {
        const generation = this.generation;
        const packages = this.state.packages;
        this.publish({ status: "saving" });
        const saved = await this.repository.save(this.ownerId, packages, this.revision);
        this.revision = saved.revision;
        this.savedGeneration = generation;
      }
      this.publish({ status: "saved", unsaved: false, error: "" });
    } catch (error) {
      this.publish({ status: "error", unsaved: true, error: packageStorageError(error) });
    }
  }

  retry = () => this.state.canEdit ? this.flush() : this.initialize();
}
