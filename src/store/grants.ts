import { errorText } from "../lib/platform";
import { createGrant, createNextCycle, ensureClient, saveGrant, withStatus } from "../lib/vault";
import { ME } from "../lib/model";
import { seriesKey } from "../lib/series";
import * as todoist from "../lib/todoist";
import { markWrite, type Helpers } from "./helpers";
import type { GetState, SetState, State } from "./types";

/** Applications. */
export function grantsActions(set: SetState, get: GetState, { resolveFolder, forgetAliases, replaceGrant, writeIcs, withTodoist, projectFor, reloadSoon }: Helpers) {
  // Serialize updates so two quick edits cannot both try to rename the same folder
  // (which used to recreate the old one).
  let updateChain: Promise<unknown> = Promise.resolve();

  return {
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
  } satisfies Partial<State>;
}
