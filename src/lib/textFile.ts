import { basename, dirname, joinPath, type VaultFS } from "./fs/types";
import { todayISO } from "./util";

/**
 * One vault file open in an editor. The same file can change underneath it (Obsidian, Dropbox, another
 * computer), so it's written only when there are edits to save, and never over text the editor hasn't seen.
 */
export class TextFile {
  /** The file's text when last read or written here: null if there was no file, undefined before the first read. */
  private known: string | null | undefined;
  /** Edits that aren't in the file yet. */
  private unsaved: string | null = null;
  /** Reads and writes run one at a time, so a save can't mistake the one before it for an outside change. */
  private queue: Promise<unknown> = Promise.resolve();
  /** True once anything has been written. */
  wrote = false;

  constructor(private fs: VaultFS, private path: string) {}

  get dirty() {
    return this.unsaved !== null;
  }

  edit(text: string) {
    this.unsaved = text;
  }

  /**
   * The file's text (null if there's no file), when it's new to the editor. Undefined when it's what the
   * editor already has, or there are unsaved edits to keep instead. Throws if the file can't be read.
   */
  load(): Promise<string | null | undefined> {
    return this.next(async () => {
      if (this.dirty) return undefined;
      const disk = await this.read();
      if (this.dirty || disk === this.known) return undefined;
      this.known = disk;
      return disk;
    });
  }

  /**
   * Save any unsaved edits. If the file was changed elsewhere since it was last read, that version is kept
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
      if (disk !== text) {
        await this.fs.writeText(this.path, text);
        this.wrote = true;
      }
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
    const [, name, ext] = /^(.*?)(\.[^.]*)?$/.exec(basename(this.path))!;
    const copy = (n: string) => joinPath(dirname(this.path), `${name}-other-version-${todayISO()}${n}${ext ?? ""}`);
    let p = copy("");
    for (let n = 2; await this.fs.exists(p); n++) p = copy(`-${n}`);
    return p;
  }
}
