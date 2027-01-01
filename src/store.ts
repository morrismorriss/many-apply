import { create } from "zustand";
import type { VaultFS } from "./lib/fs/types";
import { MemoryFS } from "./lib/fs/memory";
import { TauriFS, keepOnly } from "./lib/fs/tauri";
import { VaultGuard } from "./lib/guard";
import { PAIRING_KEY, errorText, forgetVaults, getPref, isTauri, setPref, setSecret } from "./lib/platform";
import { sampleVault } from "./lib/sample";
import {
  createGrant,
  createNextCycle,
  ensureClient,
  initVault,
  loadVault,
  saveGrant,
  saveSettings,
  trash,
  withStatus,
  writeClient,
  writeFunder,
  writeLibrary,
  type VaultData,
} from "./lib/vault";
import type { Client, Funder, Grant, GrantFM, LibraryItem, Recurrence, ReportDate, Settings, Status, TimeEntry } from "./lib/model";
import { ME, isFor } from "./lib/model";
import { seriesKey } from "./lib/series";
import * as todoist from "./lib/todoist";
import { calendarEvents, toICS } from "./lib/stats";
import { debounce, fmtMinutes, todayISO } from "./lib/util";
import { createDonor, writeDonor, type Donor } from "./lib/donors";
import { writeSample, type WorkSample } from "./lib/samples";
import { writeDocument, type VaultDocument } from "./lib/documents";

export type ScreenId =
  | "dashboard" | "research" | "pipeline" | "calendar" | "library" | "cv" | "documents" | "feeds" | "funders" | "clients" | "giving" | "reports" | "import" | "settings";

export type Route =
  | { screen: ScreenId }
  | { screen: "draft"; folder: string; draft: string }
  | { screen: "budget"; folder: string }
  | { screen: "libraryBudget"; file: string };

export type DrawerTarget =
  | { kind: "grant"; id: string }
  | { kind: "funder"; id: string }
  | { kind: "client"; id: string }
  | { kind: "donor"; id: string }
  | { kind: "library"; id: string }
  | { kind: "sample"; id: string }
  | { kind: "document"; id: string };

interface Toast {
  id: number;
  text: string;
  tone?: "ok" | "warn" | "error";
  action?: { label: string; run: () => void };
}

/** A running timer. Kept in local prefs so it survives a reload or restart. */
export interface RunningTimer {
  folder: string;
  title: string;
  start: number; // ms since epoch
}

function loadTimer(): RunningTimer | null {
  try {
    const t = JSON.parse(getPref("timer") ?? "null");
    return t && typeof t.folder === "string" && typeof t.start === "number" ? t : null;
  } catch {
    return null;
  }
}

interface State {
  fs: VaultFS | null;
  data: VaultData | null;
  loading: boolean;
  error: string | null;
  route: Route;
  drawer: DrawerTarget | null;
  /** Bumped when a different target is opened, so a folder rename does not remount the drawer. */
  drawerKey: number;
  drawerPinned: boolean;
  drawerExpanded: boolean;
  clientFilter: string; // "" = all clients
  toasts: Toast[];
  timer: RunningTimer | null;

  startTimer(folder: string): Promise<void>;
  stopTimer(note?: string): Promise<void>;
  discardTimer(): void;
  logTime(folder: string, entry: TimeEntry): Promise<void>;
  openVault(path: string | null): Promise<void>;
  openDemo(reset?: boolean): Promise<void>;
  closeVault(): void;
  reload(): Promise<void>;
  go(route: Route): void;
  openDrawer(t: DrawerTarget): void;
  closeDrawer(): void;
  setDrawer(p: { pinned?: boolean; expanded?: boolean }): void;
  setClientFilter(c: string): void;
  toast(text: string, tone?: Toast["tone"], action?: Toast["action"]): void;
  dismissToast(id: number): void;

  addGrant(partial: Partial<GrantFM>, body?: string): Promise<Grant>;
  updateGrant(folder: string, fn: (g: Grant) => Grant): Promise<Grant | null>;
  setStatus(folder: string, status: Status): Promise<void>;
  setRecurrence(folder: string, recurrence: Recurrence): Promise<void>;
  /** Copy an application into next year's cycle, starting in Researching. */
  startNextCycle(folder: string, opts?: { deadline?: string; copyDrafts?: boolean; copyBudget?: boolean }): Promise<Grant | null>;
  createPlanningTasks(folder: string, explicit?: boolean): Promise<void>;
  addReport(folder: string, r: ReportDate): Promise<void>;
  deleteGrant(folder: string): Promise<void>;
  saveFunder(f: Funder): Promise<void>;
  /** Move a funder to the vault's trash (with Undo). Applications to it keep their funder name. */
  deleteFunder(slug: string): Promise<void>;
  saveClient(c: Client): Promise<void>;
  addClient(name: string): Promise<string>;
  saveDonor(d: Donor): Promise<void>;
  addDonor(name: string, client?: string): Promise<string>;
  /**
   * Move files to the vault's trash. The screen updates at once (via `removeLocal`); the files move right
   * after and the vault re-reads in the background. Offers Undo.
   */
  trashPaths(paths: string[], removeLocal: (d: VaultData) => VaultData, message?: string): Promise<void>;
  deleteDonor(slug: string): Promise<void>;
  saveLibrary(item: LibraryItem): Promise<void>;
  saveSample(s: WorkSample): Promise<void>;
  saveDocument(d: VaultDocument): Promise<void>;
  updateSettings(fn: (s: Settings) => Settings): Promise<void>;
  /** Run a function that writes files directly, then reload. */
  mutate<T>(fn: (fs: VaultFS) => Promise<T>): Promise<T>;
}

let unwatch: (() => void) | null = null;
let guard: VaultGuard | null = null;
let lastOwnWrite = 0;
let toastId = 0;

let reloadSeq = 0;

/** Note a change the app made itself, so the folder watcher doesn't reload for the media files and folders in it. */
function markWrite() {
  lastOwnWrite = Date.now();
}

export const useStore = create<State>((set, get) => {
  // A grant's folder changes when its deadline month, funder or title changes. Keep
  // stale callers pointed at the new folder, and serialize updates so two quick edits
  // cannot both try to rename the same folder (which used to recreate the old one).
  const folderAliases = new Map<string, string>();
  let updateChain: Promise<unknown> = Promise.resolve();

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

  /** Open a vault. On failure, keep whatever was open before and report why. Returns true on success. */
  const attach = async (fs: VaultFS): Promise<boolean> => {
    const prev = { fs: get().fs, data: get().data };
    set({ loading: true, error: null });
    let data: VaultData;
    const nextGuard = new VaultGuard(fs, onMerge);
    try {
      if (fs instanceof TauriFS) await fs.open();
      await initVault(fs);
      const loaded = await nextGuard.load(loadVault);
      loaded.commit();
      data = loaded.data;
    } catch (e) {
      if (isTauri) await keepOnly(prev.fs).catch(() => {});
      const why = errorText(e);
      set({
        ...prev,
        loading: false,
        error: `Couldn't open that folder: ${why}`,
      });
      return false;
    }
    // Access to the last vault ends here.
    if (isTauri) await keepOnly(fs).catch((e) => console.warn("Couldn't save which vault is open:", errorText(e)));
    unwatch?.();
    unwatch = null;
    folderAliases.clear();
    guard = nextGuard;
    set({ fs, data, loading: false, drawer: null, route: { screen: "dashboard" } });
    const saved = getPref("clientFilter") ?? "";
    if (saved && !data.clients.some((c) => c.slug === saved)) set({ clientFilter: "" });
    try {
      let changed = new Set<string>();
      const check = debounce(async () => {
        const paths = [...changed];
        changed = new Set();
        const text = paths.filter((p) => /\.(md|csv)$/i.test(p));
        const otherChange = text.length < paths.length && Date.now() - lastOwnWrite >= 1500;
        if (otherChange || (await nextGuard.changedOutside(text))) void get().reload();
      }, 500);
      unwatch = await fs.watch((paths) => {
        for (const p of paths) changed.add(p);
        check();
      });
    } catch (e) {
      // Watching is a nice-to-have; the vault still works without it.
      console.warn("Folder watching unavailable:", errorText(e));
    }
    writeIcs();
    return true;
  };

  return {
    fs: null,
    data: null,
    loading: false,
    error: null,
    route: { screen: "dashboard" },
    drawer: null,
    drawerKey: 0,
    drawerPinned: getPref("drawerPinned") === "1",
    drawerExpanded: false,
    clientFilter: getPref("clientFilter") ?? "",
    toasts: [],
    timer: loadTimer(),

    async startTimer(folder) {
      if (get().timer) await get().stopTimer();
      const g = get().data?.grants.find((x) => x.folder === folder);
      const timer = { folder, title: g?.fm.title ?? folder, start: Date.now() };
      setPref("timer", JSON.stringify(timer));
      set({ timer });
    },
    async stopTimer(note = "") {
      const t = get().timer;
      if (!t) return;
      setPref("timer", null);
      set({ timer: null });
      const minutes = Math.max(1, Math.round((Date.now() - t.start) / 60000));
      const grants = get().data?.grants ?? [];
      // The folder is renamed when a title or deadline changes, so fall back to the alias and then the title.
      const g = grants.find((x) => x.folder === resolveFolder(t.folder)) ?? grants.find((x) => x.fm.title === t.title);
      if (!g) {
        get().toast(`Couldn't find "${t.title}" to log ${minutes} min`, "warn");
        return;
      }
      await get().logTime(g.folder, { date: todayISO(new Date(t.start)), minutes, note });
      get().toast(`Logged ${fmtMinutes(minutes)} on ${g.fm.title}`);
    },
    discardTimer() {
      setPref("timer", null);
      set({ timer: null });
    },
    async logTime(folder, entry) {
      await get().updateGrant(folder, (g) => ({ ...g, fm: { ...g.fm, time_log: [...g.fm.time_log, entry] } }));
    },

    async openVault(path) {
      if (!path) return;
      if (!isTauri) return get().openDemo();
      if (await attach(new TauriFS(path))) setPref("vault", path);
      else if (get().data) get().toast(get().error ?? "Couldn't open that folder", "error");
    },
    async openDemo(reset = false) {
      if (reset) MemoryFS.reset();
      const { files, staleDrafts } = sampleVault();
      const fs = new MemoryFS(files);
      const old = Date.now() - 10 * 86400000;
      for (const p of staleDrafts) fs.touch(p, old);
      if ((await attach(fs)) && !isTauri) setPref("vault", "demo");
    },
    closeVault() {
      unwatch?.();
      unwatch = null;
      folderAliases.clear();
      setPref("vault", null);
      void forgetVaults().catch((e) => console.warn("Couldn't forget the vault:", errorText(e)));
      set({ fs: null, data: null, drawer: null, route: { screen: "dashboard" } });
    },
    async reload() {
      const fs = get().fs;
      if (!fs) return;
      // When reloads overlap, only the newest result is kept, so a slow older read can't undo a newer change.
      const seq = ++reloadSeq;
      const g = guard!;
      // Read again if the app saved something meanwhile, so the screen doesn't step back to before it.
      for (let tries = 0; tries < 3; tries++) {
        const before = g.writes;
        const { data, commit } = await g.load(loadVault);
        if (seq !== reloadSeq || get().fs !== fs) return;
        if (g.writes !== before && tries < 2) continue;
        commit();
        set({ data });
        return;
      }
    },
    go(route) {
      set({ route });
      if (!get().drawerPinned) set({ drawer: null, drawerExpanded: false });
      else set({ drawerExpanded: false });
    },
    openDrawer(t) {
      const target = t.kind === "grant" ? { ...t, id: resolveFolder(t.id) } : t;
      set({ drawer: target, drawerKey: get().drawerKey + 1 });
    },
    closeDrawer() {
      set({ drawer: null, drawerExpanded: false });
    },
    setDrawer(p) {
      if (p.pinned !== undefined) setPref("drawerPinned", p.pinned ? "1" : "0");
      set({ drawerPinned: p.pinned ?? get().drawerPinned, drawerExpanded: p.expanded ?? get().drawerExpanded });
    },
    setClientFilter(c) {
      setPref("clientFilter", c);
      set({ clientFilter: c });
    },
    toast(text, tone = "ok", action) {
      const id = ++toastId;
      set({ toasts: [...get().toasts, { id, text, tone, action }] });
      setTimeout(() => get().dismissToast(id), action ? 8000 : 4000);
    },
    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },

    async addGrant(partial, body) {
      const fs = get().fs!;
      markWrite();
      // Several clients can be given; the first is the main one.
      const clients = partial.clients?.length ? [...new Set(partial.clients)] : [partial.client || get().clientFilter || ME];
      for (const c of clients) {
        if (c !== ME && !get().data?.clients.some((x) => x.slug === c)) await ensureClient(fs, c);
      }
      const g = await createGrant(fs, { ...partial, client: clients[0], clients }, body);
      await get().reload();
      // The grant was created already in planning, so setStatus's "moved into planning" check won't fire.
      if (g.fm.status === "planning") await get().createPlanningTasks(g.folder);
      writeIcs();
      return g;
    },

    updateGrant(folder, fn) {
      const run = updateChain.then(async () => {
        const current = resolveFolder(folder);
        const { fs, data } = get();
        const g = data?.grants.find((x) => x.folder === current);
        if (!fs || !g) return null;
        markWrite();
        try {
          const next = await saveGrant(fs, fn(g));
          replaceGrant(current, next);
          // Renaming the folder also updates the Library and samples that point at it.
          if (next.folder !== current) reloadSoon();
          writeIcs();
          return next;
        } catch (e) {
          get().toast(errorText(e), "error");
          return null;
        }
      });
      updateChain = run.then(() => undefined, () => undefined);
      return run;
    },

    async setStatus(folder, status) {
      const current = resolveFolder(folder);
      const g0 = get().data?.grants.find((x) => x.folder === current);
      if (!g0) return;
      const wasPlanning = g0.fm.status === "planning";
      const g = g0.fm.status === status ? g0 : await get().updateGrant(current, (g) => ({ ...g, fm: withStatus(g.fm, status) }));
      if (!g) return;
      if (status === "planning" && !wasPlanning && g.fm.todoist_task_ids.length === 0) await get().createPlanningTasks(g.folder);
      if (status === "submitted" && g0.fm.status !== "submitted" && g.fm.todoist_task_ids.length) {
        await withTodoist(async (token) => {
          const { completedIds, failedIds } = await todoist.completeTasks(token, g.fm.todoist_task_ids);
          if (failedIds.length) {
            await get().updateGrant(g.folder, (x) => ({
              ...x,
              fm: { ...x.fm, todoist_task_ids: x.fm.todoist_task_ids.filter((id) => !completedIds.includes(id)) },
            }));
            get().toast(`Completed ${completedIds.length} of ${completedIds.length + failedIds.length} Todoist tasks; ${failedIds.length} couldn't be completed.`, "warn");
          } else if (completedIds.length) {
            get().toast(`Completed ${completedIds.length} Todoist task${completedIds.length === 1 ? "" : "s"}`);
          }
        });
      }
    },

    async setRecurrence(folder, recurrence) {
      const current = resolveFolder(folder);
      const g = get().data?.grants.find((x) => x.folder === current);
      if (!g) return;
      await get().updateGrant(current, (x) => ({
        ...x,
        fm: {
          ...x.fm,
          recurrence,
          series: recurrence === "annual" ? x.fm.series || seriesKey(x) : x.fm.series,
        },
      }));
    },

    async startNextCycle(folder, opts = {}) {
      const { fs, data } = get();
      const source = data?.grants.find((x) => x.folder === resolveFolder(folder));
      if (!fs || !source) return null;
      markWrite();
      const g = await createNextCycle(fs, source, opts);
      // Make last year's application part of the same explicit series too.
      if (!source.fm.series || source.fm.recurrence !== "annual") {
        const linked = await saveGrant(fs, {
          ...source,
          fm: { ...source.fm, series: g.fm.series, recurrence: "annual" },
        });
        replaceGrant(source.folder, linked);
      }
      await get().reload();
      if (g.fm.status === "planning") await get().createPlanningTasks(g.folder);
      writeIcs();
      return g;
    },

    async createPlanningTasks(folder, explicit = false) {
      const g = get().data?.grants.find((x) => x.folder === folder);
      if (!g) return;
      if (!g.fm.deadline) {
        if (explicit) get().toast("Add a deadline first, so tasks have a due date.", "warn");
        return;
      }
      if (explicit && !(await todoist.getToken())) {
        get().toast("Connect Todoist in Settings first.", "warn");
        return;
      }
      await withTodoist(async (token, s) => {
        const pid = await projectFor(token, s, g.fm.client);
        const ids = await todoist.tasksForPlanning(token, s, g, pid);
        if (ids.length) {
          await get().updateGrant(g.folder, (x) => ({ ...x, fm: { ...x.fm, todoist_task_ids: [...x.fm.todoist_task_ids, ...ids] } }));
          get().toast(`Added ${ids.length} Todoist task${ids.length === 1 ? "" : "s"}`);
        }
      });
    },

    async addReport(folder, r) {
      let g = await get().updateGrant(folder, (g) => ({ ...g, fm: { ...g.fm, reports: [...g.fm.reports, r] } }));
      if (!g || !r.due) return;
      await withTodoist(async (token, s) => {
        const pid = await projectFor(token, s, g!.fm.client);
        const ids = await todoist.tasksForReport(token, s, g!, r, pid);
        if (!ids.length) return;
        g = await get().updateGrant(folder, (x) => {
          const reports = [...x.fm.reports];
          const i = reports.length - 1;
          reports[i] = { ...reports[i], todoist_task_id: ids[0] };
          return { ...x, fm: { ...x.fm, reports, todoist_task_ids: [...x.fm.todoist_task_ids, ...ids] } };
        });
        get().toast("Added the report to Todoist");
      });
    },

    async deleteGrant(folder) {
      const current = resolveFolder(folder);
      if (get().drawer?.id === folder || get().drawer?.id === current) set({ drawer: null });
      forgetAliases(folder);
      forgetAliases(current);
      await get().trashPaths([`grants/${current}`], (d) => ({ ...d, grants: d.grants.filter((g) => g.folder !== current) }));
    },

    async saveFunder(f) {
      await saveRecord((fs) => writeFunder(fs, f));
      await get().reload();
    },
    async saveClient(c) {
      await saveRecord((fs) => writeClient(fs, c));
      await get().reload();
    },
    async addClient(name) {
      markWrite();
      const r = await ensureClient(get().fs!, name);
      await get().reload();
      return r.slug;
    },
    async saveDonor(d) {
      if (!(await saveRecord((fs) => writeDonor(fs, d)))) return;
      const data = get().data!;
      set({ data: { ...data, donors: data.donors.map((x) => (x.slug === d.slug ? d : x)) } });
    },
    async addDonor(name, client) {
      markWrite();
      const slug = await createDonor(get().fs!, name, client);
      await get().reload();
      return slug;
    },
    async deleteFunder(slug) {
      const d = get().drawer;
      if (d?.kind === "funder" && d.id === slug) set({ drawer: null });
      await get().trashPaths([`funders/${slug}.md`], (x) => ({ ...x, funders: x.funders.filter((f) => f.slug !== slug) }));
    },
    async deleteDonor(slug) {
      if (get().drawer?.id === slug) set({ drawer: null });
      await get().trashPaths([`donors/${slug}.md`], (d) => ({ ...d, donors: d.donors.filter((x) => x.slug !== slug) }));
    },
    async trashPaths(paths, removeLocal, message = "Moved to trash") {
      const fs = get().fs;
      if (!fs) return;
      const before = get().data;
      if (before) set({ data: removeLocal(before) });
      markWrite();
      const moved: [string, string][] = [];
      try {
        for (const p of paths) if (await fs.exists(p)) moved.push([p, await trash(fs, p)]);
      } catch (e) {
        get().toast(`Couldn't move it to trash: ${errorText(e)}`, "error");
        await get().reload();
        return;
      }
      get().toast(message, "ok", {
        label: "Undo",
        run: async () => {
          markWrite();
          for (const [p, dest] of [...moved].reverse()) await fs.rename(dest, p);
          await get().reload();
          writeIcs();
        },
      });
      void get().reload().then(() => {
        markWrite();
        writeIcs();
      });
    },
    async saveLibrary(item) {
      if (!(await saveRecord((fs) => writeLibrary(fs, item)))) return;
      const d = get().data!;
      set({ data: { ...d, library: d.library.map((x) => (x.path === item.path ? item : x)) } });
    },
    async saveSample(sample) {
      if (!(await saveRecord((fs) => writeSample(fs, sample)))) return;
      const d = get().data!;
      set({ data: { ...d, samples: d.samples.map((x) => (x.path === sample.path ? sample : x)) } });
    },
    async saveDocument(doc) {
      if (!(await saveRecord((fs) => writeDocument(fs, doc)))) return;
      const d = get().data!;
      set({ data: { ...d, documents: d.documents.map((x) => (x.path === doc.path ? doc : x)) } });
    },
    async updateSettings(fn) {
      const d = get().data!;
      const settings = fn(d.settings);
      set({ data: { ...d, settings } });
      markWrite();
      await saveSettings(get().fs!, settings);
      if (settings.pairingCode !== d.settings.pairingCode) {
        try {
          await setSecret(PAIRING_KEY, settings.pairingCode || null);
        } catch (e) {
          console.warn("Couldn't save the pairing code:", errorText(e));
        }
      }
      if (settings.keepIcsUpdated) writeIcs();
    },
    async mutate(fn) {
      markWrite();
      const r = await fn(get().fs!);
      await get().reload();
      markWrite();
      writeIcs();
      return r;
    },
  };
});

// ---- Selectors / helpers

export function useFiltered<T extends { fm: { client: string; clients?: unknown } }>(xs: T[]): T[] {
  const c = useStore((s) => s.clientFilter);
  return c ? xs.filter((x) => isFor(x.fm, c)) : xs;
}

export function useGrants(): Grant[] {
  const grants = useStore((s) => s.data?.grants ?? EMPTY);
  return useFiltered(grants);
}
const EMPTY: Grant[] = [];

export function useLookups() {
  const data = useStore((s) => s.data);
  const funders = new Map((data?.funders ?? []).map((f) => [f.slug, f]));
  const clients = new Map((data?.clients ?? []).map((c) => [c.slug, c]));
  return {
    funderName: (slug: string) => funders.get(slug)?.fm.name ?? (slug ? slug.replace(/-/g, " ") : ""),
    funder: (slug: string) => funders.get(slug),
    client: (slug: string) => clients.get(slug),
    clientName: (slug: string) => (slug === ME ? "Me" : clients.get(slug)?.fm.name ?? slug),
  };
}
