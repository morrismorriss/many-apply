import { Channel, invoke } from "@tauri-apps/api/core";
import type { Entry, VaultFS } from "./types";

/** Headers can only hold plain characters, so names and paths are sent encoded. */
export const headers = (h: Record<string, string>) => ({
  headers: Object.fromEntries(Object.entries(h).map(([k, v]) => [k, encodeURIComponent(v)])),
});

/**
 * The vault on disk. Every path is relative to it: the desktop side (src-tauri/src/vault.rs) checks each one and
 * only works inside folders the user picked. `root` is the folder's full path, as the folder dialog gave it.
 */
export class TauriFS implements VaultFS {
  readonly kind = "tauri" as const;
  constructor(readonly root: string) {}

  /** Ask for access to the folder. Refused unless the user picked it, now or when it was last open. */
  async open() {
    await invoke("vault_open", { root: this.root });
  }

  /** Copy a file the user picked into the vault, without loading it into memory. Works once per picked file. */
  async copyIn(id: number, to: string) {
    await invoke("vault_import", { root: this.root, id, to });
  }

  /** Choose a folder to move the vault into. Returns where the vault will be, or null if cancelled. */
  async pickMove() {
    return invoke<string | null>("vault_pick_move", { root: this.root });
  }
  /** Move the vault to the place just picked. `left` counts files that changed during the move and stayed behind. */
  async move() {
    return invoke<{ to: string; left: number }>("vault_move", { root: this.root });
  }

  async readText(p: string) {
    return new TextDecoder().decode(await this.readBytes(p));
  }
  async writeText(p: string, text: string) {
    await this.writeBytes(p, new TextEncoder().encode(text));
  }
  async readBytes(p: string) {
    return new Uint8Array(await invoke<ArrayBuffer>("vault_read", { root: this.root, path: p }));
  }
  async writeBytes(p: string, data: Uint8Array) {
    await invoke("vault_write", data, headers({ root: this.root, path: p }));
  }
  async exists(p: string) {
    return invoke<boolean>("vault_exists", { root: this.root, path: p });
  }
  async mkdir(p: string) {
    await invoke("vault_mkdir", { root: this.root, path: p });
  }
  async list(dir: string) {
    return invoke<Entry[]>("vault_list", { root: this.root, dir });
  }
  async rename(from: string, to: string) {
    await invoke("vault_rename", { root: this.root, from, to });
  }
  async remove(p: string) {
    await invoke("vault_remove", { root: this.root, path: p });
  }

  async watch(onChange: (paths: string[]) => void) {
    const channel = new Channel<string[]>((all) => {
      const paths = all.filter((p) => !p.startsWith(".manyapply/"));
      if (paths.length) onChange(paths);
    });
    const id = await invoke<number>("vault_watch", { root: this.root, onChange: channel });
    return () => void invoke("vault_unwatch", { id });
  }
}

/** End access to every folder but this one, and reopen it next time. With null, only end access. */
export async function keepOnly(fs: VaultFS | null) {
  await invoke("vault_keep_only", { root: fs instanceof TauriFS ? fs.root : null });
}
