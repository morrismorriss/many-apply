import { parseFrontmatter, stringifyFrontmatter } from "../frontmatter";
import { basename, isSafeSegment, safeDraftPath, type VaultFS } from "../fs/types";
import { type Grant, type GrantFM, type Status } from "../model";
import { nextCycleDeadline, nextCycleTitle, seriesKey } from "../series";
import { asArray, fromISO, slugify, todayISO } from "../util";
import { readSample, recordSampleUsedIn } from "../samples";
import { GRANT_ORDER, normalizeGrant, grantToYaml } from "./grantFile";
import { LIB_ORDER, readLibrary, recordUsedIn } from "./library";
import { defaultGrantBody, bodySection, setBodySection } from "./grantBody";

export function grantFolderName(fm: { deadline?: string; funder?: string; title?: string }): string {
  const ym = /^(\d{4})-(\d{2})/.exec(fm.deadline || "");
  const prefix = ym ? `${ym[1]}-${ym[2]}` : "rolling";
  const funder = fm.funder ? slugify(fm.funder, 40) : "";
  let title = slugify(fm.title || "untitled", 40);
  if (funder && title.startsWith(funder)) title = title.slice(funder.length).replace(/^-/, "") || title;
  return [prefix, funder, title].filter(Boolean).join("-");
}

async function uniqueFolder(fs: VaultFS, base: string, ignore?: string): Promise<string> {
  let name = base;
  let i = 2;
  while (name !== ignore && (await fs.exists(`grants/${name}`))) name = `${base}-${i++}`;
  return name;
}

export async function writeGrant(fs: VaultFS, g: Grant): Promise<void> {
  if (!isSafeSegment(g.folder)) throw new Error("Refusing to write an unsafe grant folder");
  const text = stringifyFrontmatter(grantToYaml(g.fm), g.body, GRANT_ORDER);
  await fs.writeText(`grants/${g.folder}/grant.md`, text);
}

/** Save a grant, renaming its folder if the deadline month or funder changed. Returns the (new) folder. */
export async function saveGrant(fs: VaultFS, g: Grant, opts: { touch?: boolean } = {}): Promise<Grant> {
  const fm = { ...g.fm, updated: opts.touch === false ? g.fm.updated : todayISO() };
  let folder = g.folder;
  // Saving an old folder name would recreate it after a rename, leaving two copies of
  // the same application. Callers should resolve renames first.
  if (!(await fs.exists(`grants/${folder}`))) {
    throw new Error(`The application folder "${folder}" is missing. It may have been moved or deleted; reload the vault.`);
  }
  const wanted = grantFolderName(fm);
  const next = await uniqueFolder(fs, wanted, folder);
  if (next !== folder) {
    await fs.rename(`grants/${folder}`, `grants/${next}`);
    await renameUsedIn(fs, folder, next);
    folder = next;
  }
  const out = { ...g, folder, fm, lastEdited: Date.now() };
  await writeGrant(fs, out);
  return out;
}

async function renameUsedIn(fs: VaultFS, from: string, to: string) {
  const entries = [...(await fs.list("library")), ...(await fs.list("samples"))];
  for (const e of entries) {
    if (e.isDir || !e.path.endsWith(".md")) continue;
    const text = await fs.readText(e.path);
    if (!text.includes(from)) continue;
    const { data, body } = parseFrontmatter(text);
    const used = asArray(data.used_in);
    if (!used.includes(from)) continue;
    data.used_in = used.map((u) => (u === from ? to : u));
    await fs.writeText(e.path, stringifyFrontmatter(data, body, LIB_ORDER));
  }
}

export async function createGrant(fs: VaultFS, partial: Partial<GrantFM>, body = defaultGrantBody()): Promise<Grant> {
  const today = todayISO();
  const status = (partial.status as Status) || "researching";
  const fm = normalizeGrant(
    {
      ...partial,
      status,
      created: today,
      updated: today,
      status_history: [{ status, date: today }],
    },
    "",
  );
  const folder = await uniqueFolder(fs, grantFolderName(fm));
  const g: Grant = { folder, fm, body, lastEdited: Date.now() };
  await fs.mkdir(`grants/${folder}/drafts`);
  await fs.mkdir(`grants/${folder}/attachments`);
  await writeGrant(fs, g);
  return g;
}

export interface NextCycleOptions {
  deadline?: string;
  title?: string;
  status?: Status;
  copyDrafts?: boolean;
  copyBudget?: boolean;
}

/**
 * Create next year's application from an existing one, linked through the same series.
 * The new cycle starts with last year's details and, by default, its drafts, budget and assets, but none of its results.
 */
export async function createNextCycle(fs: VaultFS, source: Grant, opts: NextCycleOptions = {}): Promise<Grant> {
  const deadline = opts.deadline || nextCycleDeadline(source.fm.deadline) || "";
  // Carry the questions and notes forward, but not last year's submitted text.
  const submitted = bodySection(source.body, "Submitted application");
  const body = submitted ? setBodySection(source.body, "Submitted application", "") : source.body;
  const g = await createGrant(
    fs,
    {
      title: opts.title ?? nextCycleTitle(source.fm.title, fromISO(deadline)?.getFullYear()),
      client: source.fm.client,
      clients: source.fm.clients,
      funder: source.fm.funder,
      url: source.fm.url,
      type: source.fm.type,
      series: source.fm.series || seriesKey(source),
      recurrence: "annual",
      status: opts.status ?? "researching",
      amount_requested: source.fm.amount_requested,
      max_award: source.fm.max_award,
      currency: source.fm.currency,
      deadline,
      deadline_type: source.fm.deadline_type,
      project: source.fm.project,
      location: source.fm.location,
      tags: [...source.fm.tags],
      work_samples: [...source.fm.work_samples],
      library_items: [...source.fm.library_items],
      documents: [...source.fm.documents],
    },
    body,
  );

  if (opts.copyDrafts !== false) {
    for (const draft of await listDrafts(fs, source.folder)) {
      try {
        await fs.writeText(`grants/${g.folder}/${draft}`, await fs.readText(`grants/${source.folder}/${draft}`));
      } catch {
        /* A draft that can't be read shouldn't stop the new cycle. */
      }
    }
  }
  if (opts.copyBudget !== false && (await fs.exists(`grants/${source.folder}/budget.csv`))) {
    try {
      await fs.writeText(`grants/${g.folder}/budget.csv`, await fs.readText(`grants/${source.folder}/budget.csv`));
    } catch {
      /* The application still works without last year's budget. */
    }
  }

  for (const path of g.fm.library_items) {
    try {
      await recordUsedIn(fs, await readLibrary(fs, `library/${path}`), g.folder);
    } catch {
      /* The answer may have moved since the source application used it. */
    }
  }
  for (const path of g.fm.work_samples) {
    try {
      await recordSampleUsedIn(fs, await readSample(fs, `samples/${path}`), g.folder);
    } catch {
      /* Same for work samples. */
    }
  }
  return g;
}

export async function readDraft(fs: VaultFS, folder: string, draft: string): Promise<string> {
  const safe = safeDraftPath(draft);
  if (!safe || !isSafeSegment(folder)) return "";
  try {
    return await fs.readText(`grants/${folder}/${safe}`);
  } catch {
    return "";
  }
}

export async function listDrafts(fs: VaultFS, folder: string): Promise<string[]> {
  const entries = await fs.list(`grants/${folder}/drafts`);
  return entries.filter((e) => !e.isDir && e.path.endsWith(".md")).map((e) => e.path.replace(`grants/${folder}/`, "")).sort();
}

export async function listAttachments(fs: VaultFS, folder: string): Promise<string[]> {
  const entries = await fs.list(`grants/${folder}/attachments`);
  return entries.filter((e) => !e.isDir).map((e) => basename(e.path)).sort();
}
