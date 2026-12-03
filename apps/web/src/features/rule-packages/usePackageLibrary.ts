import { useEffect, useSyncExternalStore } from "react";
import { PackageLibrarySession } from "./packageLibrary";
import { IndexedPackageRepository } from "./packageStorage";

const repository = new IndexedPackageRepository();
const sessions = new Map<string, PackageLibrarySession>();

// The warning remains active while navigating elsewhere within the application.
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    if ([...sessions.values()].some((session) => session.getSnapshot().unsaved)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

export function usePackageLibrary(ownerId: string) {
  let session = sessions.get(ownerId);
  if (!session) {
    session = new PackageLibrarySession(repository, ownerId);
    sessions.set(ownerId, session);
  }
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => { void session.initialize(); }, [session]);
  return { ...state, persist: session.edit, retry: session.retry };
}
