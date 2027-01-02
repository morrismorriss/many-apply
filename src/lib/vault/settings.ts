import { type VaultFS } from "../fs/types";
import { DEFAULT_SETTINGS, ME, type Settings } from "../model";
import { PAIRING_KEY, getSecret, setSecret } from "../platform";
import { mergeFeeds } from "../feeds";
import { blankClient, writeClient } from "./contacts";

export async function loadSettings(fs: VaultFS): Promise<Settings> {
  try {
    const raw = JSON.parse(await fs.readText(".manyapply/settings.json"));
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      ...raw,
      customTheme: { ...DEFAULT_SETTINGS.customTheme, ...(raw.customTheme ?? {}) },
      todoist: { ...DEFAULT_SETTINGS.todoist, ...(raw.todoist ?? {}) },
      renewals: { ...DEFAULT_SETTINGS.renewals, ...(raw.renewals ?? {}) },
      pairingEnabled: raw.pairingEnabled !== false,
      feeds: mergeFeeds(raw.feeds),
      dataColors: raw.dataColors && typeof raw.dataColors === "object" ? raw.dataColors : {},
      hiddenReports: Array.isArray(raw.hiddenReports) ? raw.hiddenReports.filter((x: unknown) => typeof x === "string") : [],
    };
    // Older vaults kept the pairing code in settings.json. Move it to the keychain and scrub the file.
    const stored = typeof raw.pairingCode === "string" ? raw.pairingCode : "";
    let secret: string | null = null;
    try {
      secret = await getSecret(PAIRING_KEY);
    } catch {
      /* keychain unavailable: fall back to the old value */
    }
    settings.pairingCode = secret || stored;
    if (stored && !secret) {
      try {
        await setSecret(PAIRING_KEY, stored);
        secret = stored;
      } catch {
        /* keep the plaintext copy until the keychain can take it */
      }
    }
    if (stored && secret) {
      try {
        await saveSettings(fs, settings);
      } catch {
        /* read-only vault: it will be scrubbed on the next successful save */
      }
    }
    return settings;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

/** Settings are written to the vault, so the pairing code is deliberately left out (it lives in the keychain). */
export async function saveSettings(fs: VaultFS, s: Settings) {
  const { pairingCode, ...rest } = s;
  void pairingCode;
  await fs.writeText(".manyapply/settings.json", JSON.stringify(rest, null, 2) + "\n");
}

/** Create the vault skeleton in an empty (or existing) folder. Safe to run repeatedly. */
export async function initVault(fs: VaultFS) {
  for (const d of ["grants", "clients", "donors", "library/shared", "library/me", "library/budgets", "samples/shared", "samples/me", "documents/me", "funders", ".manyapply"]) {
    await fs.mkdir(d);
  }
  if (!(await fs.exists("clients/me.md"))) await writeClient(fs, blankClient(ME, "Me"));
  if (!(await fs.exists(".manyapply/settings.json"))) await saveSettings(fs, structuredClone(DEFAULT_SETTINGS));
  if (!(await fs.exists(".manyapply/README.md")))
    await fs.writeText(
      ".manyapply/README.md",
      "Many Apply keeps app data here. index.db / index.json are caches and safe to delete.\n" +
        "trash/ holds deleted items, imports/ holds import logs used for undo.\n",
    );
}
