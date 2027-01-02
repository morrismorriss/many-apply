import { errorText } from "../lib/platform";
import { ensureClient, trash, writeClient, writeFunder, writeLibrary } from "../lib/vault";
import { createDonor, writeDonor } from "../lib/donors";
import { writeSample } from "../lib/samples";
import { writeDocument } from "../lib/documents";
import { markWrite, type Helpers } from "./helpers";
import type { GetState, SetState, State } from "./types";

/** Funders, clients, donors, Library items, samples and documents, and moving any of them to the trash. */
export function recordsActions(set: SetState, get: GetState, { writeIcs, saveRecord }: Helpers) {
  return {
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
  } satisfies Partial<State>;
}
