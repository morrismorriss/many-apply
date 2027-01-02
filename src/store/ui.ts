import { setPref } from "../lib/platform";
import type { Helpers } from "./helpers";
import type { GetState, SetState, State } from "./types";

let toastId = 0;

/** What is on screen: route, drawer, client filter and toasts. */
export function uiActions(set: SetState, get: GetState, { resolveFolder }: Helpers) {
  return {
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
  } satisfies Partial<State>;
}
