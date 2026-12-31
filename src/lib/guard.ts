import { isSafeRelPath, type VaultFS } from "./fs/types";
import { mergeRecord } from "./merge";

/** Files the app keeps in memory as records and saves whole. Drafts, budgets and CVs look after themselves (textFile.ts). */
const RECORD = /^(grants\/[^/]+\/grant|(clients|funders|donors)\/[^/]+|(library|samples|documents)\/.+)\.md$/;

/**
 * Makes saving safe when a vault file changes outside the app. The app saves records from the copy it has in
 * memory, so without this a save could undo an edit the app hasn't seen. It replaces the write methods of `fs`
 * itself, so everything that writes to the vault is covered.
 */
export class VaultGuard {
  /** Each record's text as the app has it in memory. Moves only with memory, not each time a file is read. */
  private inMemory = new Map<string, string>();
  /** What the app last loaded from or wrote to each text file, to tell its own changes from others'. */
  private onDisk = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();
  /** Goes up as each of the app's changes starts and again as it ends, so a reload can tell if one overlapped it. */
  writes = 0;

  /** `onMerge` runs when a save found outside changes, with the path of the other version if both changed the same thing. */
  constructor(private fs: VaultFS, private onMerge: (path: string, kept: string | null) => void) {
    const write = fs.writeText.bind(fs);
    const rename = fs.rename.bind(fs);
    const remove = fs.remove.bind(fs);

    fs.writeText = (path, text) => {
      const run = this.queue.then(async () => {
        this.writes++;
        const out = RECORD.test(path) ? await this.combine(path, text, write) : text;
        await write(path, out);
        this.onDisk.set(path, out);
        // Memory holds `text`, not the combined version, until the next reload.
        if (RECORD.test(path)) this.inMemory.set(path, text);
        this.writes++;
      });
      this.queue = run.catch(() => {});
      return run;
    };
    fs.rename = async (from, to) => {
      this.writes++;
      await rename(from, to);
      for (const map of [this.inMemory, this.onDisk])
        for (const [p, text] of [...map])
          if (p === from || p.startsWith(`${from}/`)) {
            map.delete(p);
            map.set(to + p.slice(from.length), text);
          }
      this.writes++;
    };
    fs.remove = async (path) => {
      this.writes++;
      await remove(path);
      for (const map of [this.inMemory, this.onDisk])
        for (const p of [...map.keys()]) if (p === path || p.startsWith(`${path}/`)) map.delete(p);
      this.writes++;
    };
  }

  /** What to write. Throws, so nothing is written, if the file is there but can't be read. */
  private async combine(path: string, text: string, write: VaultFS["writeText"]): Promise<string> {
    if (!(await this.fs.exists(path))) return text;
    const disk = await this.fs.readText(path);
    const base = this.inMemory.get(path);
    if (disk === base || disk === text) return text;
    const merged = mergeRecord(base, text, disk);
    let kept: string | null = null;
    if (merged.conflict) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      kept = `.manyapply/trash/${stamp}__changed-elsewhere__${path.replace(/\//g, "__")}`;
      await write(kept, disk);
    }
    this.onMerge(path, kept);
    return merged.text;
  }

  /** Load with `read`, which gets a filesystem that notes what it reads. Call `commit` as the result goes into memory. */
  async load<T>(read: (fs: VaultFS) => Promise<T>): Promise<{ data: T; commit: () => void }> {
    const texts = new Map<string, string>();
    const noting: VaultFS = Object.create(this.fs);
    noting.readText = async (path) => {
      const text = await this.fs.readText(path);
      texts.set(path, text);
      return text;
    };
    const data = await read(noting);
    return {
      data,
      commit: () => {
        this.inMemory = new Map([...texts].filter(([p]) => RECORD.test(p)));
        for (const [p, text] of texts) this.onDisk.set(p, text);
      },
    };
  }

  /** True if any of these text files isn't as the app last loaded or wrote it. */
  async changedOutside(paths: Iterable<string>): Promise<boolean> {
    for (const p of paths) {
      // A full path means the watcher named the vault differently (a linked folder), so it can't be looked up here.
      if (!isSafeRelPath(p)) return true;
      try {
        const disk = (await this.fs.exists(p)) ? await this.fs.readText(p) : undefined;
        if (disk !== this.onDisk.get(p)) return true;
      } catch {
        return true;
      }
    }
    return false;
  }
}
