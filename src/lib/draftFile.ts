import type { VaultFS } from "./fs/types";
import { todayISO } from "./util";

/**
 * One draft open in the editor. The same file can change underneath it (Obsidian, Dropbox, another
 * computer), so it's written only when there is typing to save, and never over text the editor hasn't seen.
 */
export class DraftFile {
  /** The file's text when last read or written here. */
  private known = "";
  /** Typing that isn't in the file yet. */
  private unsaved: string | null = null;
  /** Reads and writes run one at a time, so a save can't mistake the one before it for an outside change. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private fs: VaultFS, private path: string) {}

  edit(text: string) {
    this.unsaved = text;
  }

  /** The text on disk, or null when there's unsaved typing to keep instead. Throws if the file can't be read. */
  load(): Promise<string | null> {
    return this.next(async () => {
      if (this.unsaved !== null) return null;
      const disk = await this.read();
      if (this.unsaved !== null) return null;
      this.known = disk ?? "";
      return this.known;
    });
  }

  /**
   * Save any unsaved typing. If the file was changed elsewhere since it was last read, that version is kept
   * beside it and its path returned. Throws, writing nothing, if the current file can't be read.
   */
  save(): Promise<string | null> {
    return this.next(async () => {
      const text = this.unsaved;
      if (text === null) return null;
      const disk = await this.read();
      let kept: string | null = null;
      if (disk !== null && disk !== this.known && disk !== text) {
        kept = await this.freeCopyPath();
        await this.fs.writeText(kept, disk);
      }
      if (disk !== text) await this.fs.writeText(this.path, text);
      this.known = text;
      if (this.unsaved === text) this.unsaved = null;
      return kept;
    });
  }

  private next<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }

  private async read(): Promise<string | null> {
    return (await this.fs.exists(this.path)) ? this.fs.readText(this.path) : null;
  }

  private async freeCopyPath(): Promise<string> {
    const base = `${this.path.replace(/\.md$/i, "")}-other-version-${todayISO()}`;
    let p = `${base}.md`;
    for (let n = 2; await this.fs.exists(p); n++) p = `${base}-${n}.md`;
    return p;
  }
}
