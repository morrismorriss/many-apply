import { create } from "zustand";
import { ME, isFor, type Grant } from "./lib/model";
import { getPref } from "./lib/platform";
import { grantsActions } from "./store/grants";
import { createHelpers } from "./store/helpers";
import { recordsActions } from "./store/records";
import { loadTimer, timerActions } from "./store/timer";
import type { State } from "./store/types";
import { uiActions } from "./store/ui";
import { vaultActions } from "./store/vault";

export type { DrawerTarget, Route, RunningTimer, ScreenId } from "./store/types";

export const useStore = create<State>((set, get) => {
  const helpers = createHelpers(set, get);

  return {
    fs: null,
    data: null,
    loading: false,
    error: null,
    moving: null,
    route: { screen: "dashboard" },
    drawer: null,
    drawerKey: 0,
    drawerPinned: getPref("drawerPinned") === "1",
    drawerExpanded: false,
    clientFilter: getPref("clientFilter") ?? "",
    toasts: [],
    timer: loadTimer(),

    ...timerActions(set, get, helpers),
    ...vaultActions(set, get, helpers),
    ...uiActions(set, get, helpers),
    ...grantsActions(set, get, helpers),
    ...recordsActions(set, get, helpers),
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
