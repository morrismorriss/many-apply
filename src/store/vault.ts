import type { VaultFS } from "../lib/fs/types";
import { MemoryFS } from "../lib/fs/memory";
import { TauriFS, keepOnly } from "../lib/fs/tauri";
import { VaultGuard } from "../lib/guard";
import { PAIRING_KEY, errorText, forgetVaults, getPref, isTauri, setPref, setSecret } from "../lib/platform";
import { sampleVault } from "../lib/sample";
import { initVault, loadVault, saveSettings, type VaultData } from "../lib/vault";
import { debounce } from "../lib/util";
import { lastOwnWrite, markWrite, type Helpers } from "./helpers";
import type { GetState, SetState, State } from "./types";

let unwatch: (() => void) | null = null;
let guard: VaultGuard | null = null;
let reloadSeq = 0;

/** Opening, closing and reloading the vault, its settings, and direct writes. */
export function vaultActions(set: SetState, get: GetState, { folderAliases, writeIcs, onMerge }: Helpers) {
  /** Open a vault. On failure, keep whatever was open before and report why. Returns true on success. */
  const attach = async (fs: VaultFS): Promise<boolean> => {
    const prev = { fs: get().fs, data: get().data };
    set({ loading: true, error: null });
    let data: VaultData;
    const nextGuard = new VaultGuard(fs, onMerge);
    try {
      if (fs instanceof TauriFS) await fs.open();
      await initVault(fs);
      const loaded = await nextGuard.load(loadVault);
      loaded.commit();
      data = loaded.data;
    } catch (e) {
      if (isTauri) await keepOnly(prev.fs).catch(() => {});
      const why = errorText(e);
      set({
        ...prev,
        loading: false,
        error: `Couldn't open that folder: ${why}`,
      });
      return false;
    }
    // Access to the last vault ends here.
    if (isTauri) await keepOnly(fs).catch((e) => console.warn("Couldn't save which vault is open:", errorText(e)));
    unwatch?.();
    unwatch = null;
    folderAliases.clear();
    guard = nextGuard;
    set({ fs, data, loading: false, drawer: null, route: { screen: "dashboard" } });
    const saved = getPref("clientFilter") ?? "";
    if (saved && !data.clients.some((c) => c.slug === saved)) set({ clientFilter: "" });
    try {
      let changed = new Set<string>();
      const check = debounce(async () => {
        const paths = [...changed];
        changed = new Set();
        const text = paths.filter((p) => /\.(md|csv)$/i.test(p));
        const otherChange = text.length < paths.length && Date.now() - lastOwnWrite >= 1500;
        if (otherChange || (await nextGuard.changedOutside(text))) void get().reload();
      }, 500);
      unwatch = await fs.watch((paths) => {
        for (const p of paths) changed.add(p);
        check();
      });
    } catch (e) {
      // Watching is a nice-to-have; the vault still works without it.
      console.warn("Folder watching unavailable:", errorText(e));
    }
    writeIcs();
    return true;
  };

  return {
    async openVault(path) {
      if (!path) return;
      if (!isTauri) return get().openDemo();
      if (await attach(new TauriFS(path))) setPref("vault", path);
      else if (get().data) get().toast(get().error ?? "Couldn't open that folder", "error");
    },
    async openDemo(reset = false) {
      if (reset) MemoryFS.reset();
      const { files, staleDrafts } = sampleVault();
      const fs = new MemoryFS(files);
      const old = Date.now() - 10 * 86400000;
      for (const p of staleDrafts) fs.touch(p, old);
      if ((await attach(fs)) && !isTauri) setPref("vault", "demo");
    },
    closeVault() {
      unwatch?.();
      unwatch = null;
      folderAliases.clear();
      setPref("vault", null);
      void forgetVaults().catch((e) => console.warn("Couldn't forget the vault:", errorText(e)));
      set({ fs: null, data: null, drawer: null, route: { screen: "dashboard" } });
    },
    async reload() {
      const fs = get().fs;
      if (!fs) return;
      // When reloads overlap, only the newest result is kept, so a slow older read can't undo a newer change.
      const seq = ++reloadSeq;
      const g = guard!;
      // Read again if the app saved something meanwhile, so the screen doesn't step back to before it.
      for (let tries = 0; tries < 3; tries++) {
        const before = g.writes;
        const { data, commit } = await g.load(loadVault);
        if (seq !== reloadSeq || get().fs !== fs) return;
        if (g.writes !== before && tries < 2) continue;
        commit();
        set({ data });
        return;
      }
    },
    async updateSettings(fn) {
      const d = get().data!;
      const settings = fn(d.settings);
      set({ data: { ...d, settings } });
      markWrite();
      await saveSettings(get().fs!, settings);
      if (settings.pairingCode !== d.settings.pairingCode) {
        try {
          await setSecret(PAIRING_KEY, settings.pairingCode || null);
        } catch (e) {
          console.warn("Couldn't save the pairing code:", errorText(e));
        }
      }
      if (settings.keepIcsUpdated) writeIcs();
    },
    async mutate(fn) {
      markWrite();
      const r = await fn(get().fs!);
      await get().reload();
      markWrite();
      writeIcs();
      return r;
    },
  } satisfies Partial<State>;
}
