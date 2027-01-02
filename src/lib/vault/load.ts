import { parseFrontmatter } from "../frontmatter";
import { dirname, isSafeSegment, type VaultFS } from "../fs/types";
import { ME, type Client, type Funder, type Grant, type LibraryItem, type Settings } from "../model";
import { readDonor, type Donor } from "../donors";
import { readSample, type WorkSample } from "../samples";
import { readDocument, type VaultDocument } from "../documents";
import { normalizeGrant } from "./grantFile";
import { readFunder, blankClient, readClient } from "./contacts";
import { readLibrary } from "./library";
import { loadSettings } from "./settings";

export interface VaultData {
  grants: Grant[];
  funders: Funder[];
  clients: Client[];
  donors: Donor[];
  library: LibraryItem[];
  samples: WorkSample[];
  documents: VaultDocument[];
  libraryFolders: string[]; // relative to library/, excluding budgets
  budgetTemplates: string[]; // file names in library/budgets
  settings: Settings;
}

export async function loadVault(fs: VaultFS): Promise<VaultData> {
  const entries = await fs.list("");
  const settings = await loadSettings(fs);

  const grantDirs = new Map<string, number>(); // folder -> newest mtime
  const libFolders = new Set<string>();
  const budgetTemplates: string[] = [];
  const funderFiles: string[] = [];
  const clientFiles: string[] = [];
  const donorFiles: string[] = [];
  const libFiles: string[] = [];
  const sampleFiles: string[] = [];
  const docFiles: string[] = [];

  const slugOf = (file: string) => file.replace(/\.md$/, "");
  for (const e of entries) {
    const parts = e.path.split("/");
    if (parts[0] === "grants" && parts.length >= 3 && isSafeSegment(parts[1])) {
      const folder = parts[1];
      const isText = /\.(md|csv)$/i.test(e.path);
      if (!e.isDir && isText) grantDirs.set(folder, Math.max(grantDirs.get(folder) ?? 0, e.mtime));
      else if (!grantDirs.has(folder)) grantDirs.set(folder, 0);
    } else if (parts[0] === "funders" && parts.length === 2 && e.path.endsWith(".md") && isSafeSegment(slugOf(parts[1]))) {
      funderFiles.push(e.path);
    } else if (parts[0] === "clients" && parts.length === 2 && e.path.endsWith(".md") && isSafeSegment(slugOf(parts[1]))) {
      clientFiles.push(e.path);
    } else if (parts[0] === "donors" && parts.length === 2 && e.path.endsWith(".md") && isSafeSegment(slugOf(parts[1]))) {
      donorFiles.push(e.path);
    } else if (parts[0] === "samples" && parts.length >= 3 && isSafeSegment(parts[1]) && !e.isDir && e.path.endsWith(".md")) {
      sampleFiles.push(e.path);
    } else if (parts[0] === "documents" && parts.length >= 3 && isSafeSegment(parts[1]) && !e.isDir && e.path.endsWith(".md")) {
      docFiles.push(e.path);
    } else if (parts[0] === "library" && parts.length >= 2) {
      const rel = parts.slice(1).join("/");
      if (parts[1] === "budgets") {
        if (!e.isDir && e.path.endsWith(".csv")) budgetTemplates.push(parts.slice(2).join("/"));
        continue;
      }
      if (e.isDir) libFolders.add(rel);
      else if (e.path.endsWith(".md")) {
        libFiles.push(e.path);
        libFolders.add(dirname(rel));
      }
    }
  }

  const grants: Grant[] = [];
  await Promise.all(
    [...grantDirs.entries()].map(async ([folder, mtime]) => {
      const p = `grants/${folder}/grant.md`;
      let text: string;
      try {
        text = await fs.readText(p);
      } catch {
        return;
      }
      const { data, body } = parseFrontmatter(text);
      grants.push({ folder, fm: normalizeGrant(data, folder), body, lastEdited: mtime });
    }),
  );
  grants.sort((a, b) => a.folder.localeCompare(b.folder));

  const funders = await Promise.all(funderFiles.map((p) => readFunder(fs, p)));
  const clients = await Promise.all(clientFiles.map((p) => readClient(fs, p)));
  const library = await Promise.all(libFiles.map((p) => readLibrary(fs, p)));
  const samples = (await Promise.all(sampleFiles.map((p) => readSample(fs, p).catch(() => null)))).filter(
    (x): x is WorkSample => x !== null,
  );
  const documents = (await Promise.all(docFiles.map((p) => readDocument(fs, p).catch(() => null)))).filter(
    (x): x is VaultDocument => x !== null,
  );
  const donors = (await Promise.all(donorFiles.map((p) => readDonor(fs, p)))).sort((a, b) => a.fm.name.localeCompare(b.fm.name));

  if (!clients.some((c) => c.slug === ME)) clients.unshift(blankClient(ME, "Me"));
  clients.sort((a, b) => (a.slug === ME ? -1 : b.slug === ME ? 1 : a.fm.name.localeCompare(b.fm.name)));
  funders.sort((a, b) => a.fm.name.localeCompare(b.fm.name));
  libFolders.delete("");
  libFolders.add("shared");
  for (const c of clients) libFolders.add(c.slug);

  return {
    grants,
    funders,
    clients,
    donors,
    library: library.sort((a, b) => a.path.localeCompare(b.path)),
    samples: samples.sort((a, b) => b.fm.year.localeCompare(a.fm.year) || a.fm.title.localeCompare(b.fm.title)),
    documents: documents.sort((a, b) => a.fm.title.localeCompare(b.fm.title)),
    libraryFolders: [...libFolders].sort(),
    budgetTemplates: budgetTemplates.sort(),
    settings,
  };
}
