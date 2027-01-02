import type { VaultFS } from "../lib/fs/types";
import { type VaultData } from "../lib/vault";
import type { Client, Funder, Grant, GrantFM, LibraryItem, Recurrence, ReportDate, Settings, Status, TimeEntry } from "../lib/model";
import { type Donor } from "../lib/donors";
import { type WorkSample } from "../lib/samples";
import { type VaultDocument } from "../lib/documents";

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

export interface Toast {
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

export interface State {
  fs: VaultFS | null;
  data: VaultData | null;
  loading: boolean;
  error: string | null;
  /** Where the vault is being moved to, while it's moving. */
  moving: string | null;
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
  /** Let the user choose a new place for the vault's folder, and move it there. */
  moveVault(): Promise<void>;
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

export type SetState = (partial: Partial<State>) => void;
export type GetState = () => State;
