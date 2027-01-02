import { getPref, setPref } from "../lib/platform";
import { fmtMinutes, todayISO } from "../lib/util";
import type { Helpers } from "./helpers";
import type { GetState, RunningTimer, SetState, State } from "./types";

export function loadTimer(): RunningTimer | null {
  try {
    const t = JSON.parse(getPref("timer") ?? "null");
    return t && typeof t.folder === "string" && typeof t.start === "number" ? t : null;
  } catch {
    return null;
  }
}

/** The running timer and the time log. */
export function timerActions(set: SetState, get: GetState, { resolveFolder }: Helpers) {
  return {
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
  } satisfies Partial<State>;
}
