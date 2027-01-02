import type { VaultFS } from "../lib/fs/types";
import { errorText } from "../lib/platform";
import type { Grant, Settings } from "../lib/model";
import * as todoist from "../lib/todoist";
import { calendarEvents, toICS } from "../lib/stats";
import { debounce } from "../lib/util";
import type { GetState, SetState } from "./types";

export let lastOwnWrite = 0;

/** Note a change the app made itself, so the folder watcher doesn't reload for the media files and folders in it. */
export function markWrite() {
  lastOwnWrite = Date.now();
}

/** What the store's actions share. One set per store. */
export function createHelpers(set: SetState, get: GetState) {
  // A grant's folder changes when its deadline month, funder or title changes. Keep
  // stale callers pointed at the new folder.
  const folderAliases = new Map<string, string>();

  const resolveFolder = (folder: string) => {
    let current = folder;
    const seen = new Set<string>();
    while (folderAliases.has(current) && !seen.has(current)) {
      seen.add(current);
      current = folderAliases.get(current)!;
    }
    return current;
  };

  const forgetAliases = (folder: string) => {
    for (const [from, to] of folderAliases) if (from === folder || to === folder) folderAliases.delete(from);
  };

  const linkFolder = (from: string, to: string) => {
    if (from === to) return;
    // The target exists again, so it must resolve to itself, and anything that
    // pointed at the old name should follow the new one.
    folderAliases.delete(to);
    for (const [key, target] of [...folderAliases]) {
      if (resolveFolder(target) === from) {
        if (key === to) folderAliases.delete(key);
        else folderAliases.set(key, to);
      }
    }
    folderAliases.set(from, to);
  };

  const replaceGrant = (oldFolder: string, g: Grant) => {
    const d = get().data;
    if (!d) return;
    if (oldFolder !== g.folder) linkFolder(oldFolder, g.folder);
    const grants = d.grants.filter((x) => x.folder !== oldFolder && x.folder !== g.folder);
    grants.push(g);
    grants.sort((a, b) => a.folder.localeCompare(b.folder));
    const drawer = get().drawer;
    set({
      data: { ...d, grants },
      drawer: drawer?.kind === "grant" && drawer.id === oldFolder ? { kind: "grant", id: g.folder } : drawer,
      route: (() => {
        const r = get().route;
        if ((r.screen === "draft" || r.screen === "budget") && r.folder === oldFolder) return { ...r, folder: g.folder };
        return r;
      })(),
    });
  };

  const writeIcs = debounce(async () => {
    const { fs, data } = get();
    if (!fs || !data?.settings.keepIcsUpdated) return;
    markWrite();
    try {
      await fs.writeText(
        ".manyapply/calendar.ics",
        toICS(calendarEvents(data.grants, { projectRecurring: data.settings.renewals.showProjectedDeadlines })),
      );
    } catch (e) {
      console.warn("Couldn't update calendar.ics:", errorText(e));
    }
  }, 1500);

  const withTodoist = async (fn: (token: string, s: Settings) => Promise<void>) => {
    const s = get().data?.settings;
    if (!s?.todoist.enabled) return;
    const token = await todoist.getToken();
    if (!token) return;
    try {
      await fn(token, s);
    } catch (e) {
      get().toast(`Todoist: ${(e as Error).message}`, "warn");
    }
  };

  const projectFor = async (token: string, s: Settings, clientSlug: string) => {
    const client = get().data?.clients.find((c) => c.slug === clientSlug);
    const r = await todoist.projectFor(token, s, client);
    if (r.updatedClient) await get().saveClient(r.updatedClient);
    return r.projectId;
  };

  // A save found edits made outside the app and kept them: show them, once the save itself has finished.
  const reloadSoon = debounce(() => void get().reload(), 300);
  const onMerge = (_path: string, kept: string | null) => {
    if (kept)
      get().toast(`This was also changed outside Many Apply. Your change is saved, and the other version is in the vault as ${kept}.`, "warn");
    reloadSoon();
  };

  /** Save one record, saying so if it can't be saved. */
  const saveRecord = async (write: (fs: VaultFS) => Promise<void>): Promise<boolean> => {
    markWrite();
    try {
      await write(get().fs!);
      return true;
    } catch (e) {
      get().toast(`Couldn't save: ${errorText(e)}`, "error");
      return false;
    }
  };

  return { folderAliases, resolveFolder, forgetAliases, replaceGrant, writeIcs, withTodoist, projectFor, reloadSoon, onMerge, saveRecord };
}

export type Helpers = ReturnType<typeof createHelpers>;
