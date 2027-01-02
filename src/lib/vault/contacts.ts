import { parseFrontmatter, stringifyFrontmatter } from "../frontmatter";
import { basename, isSafeSegment, type VaultFS } from "../fs/types";
import { ME, type Client, type Funder } from "../model";
import { parseNumber, slugify, str } from "../util";
import { slugOrMe } from "./grantFile";

const FUNDER_ORDER = ["name", "website", "funder_type", "contact_name", "contact_email", "contact_phone", "contacts", "notes"];

const CLIENT_ORDER = [
  "name", "type", "contact_person", "contact_email", "website", "mission", "fiscal_year_start",
  "annual_budget", "fiscal_sponsor", "color", "todoist_project_id", "budget_template",
];

export async function readFunder(fs: VaultFS, p: string): Promise<Funder> {
  const { data, body } = parseFrontmatter(await fs.readText(p));
  const slug = basename(p).replace(/\.md$/, "");
  if (!isSafeSegment(slug)) throw new Error(`Unsafe funder file name: ${p}`);
  return {
    slug,
    fm: {
      ...data,
      name: str(data.name) || slug,
      website: str(data.website),
      funder_type: str(data.funder_type),
      contact_name: str(data.contact_name),
      contact_email: str(data.contact_email),
      contact_phone: str(data.contact_phone),
      contacts: str(data.contacts),
      notes: str(data.notes),
    },
    body,
  };
}

export function blankClient(slug: string, name: string): Client {
  return {
    slug,
    fm: {
      name,
      type: slug === ME ? "individual artist" : "nonprofit",
      contact_person: "",
      contact_email: "",
      website: "",
      mission: "",
      fiscal_year_start: "",
      annual_budget: null,
      fiscal_sponsor: "",
      color: slug === ME ? "#8a817c" : pickColor(slug),
      todoist_project_id: "",
      budget_template: "",
    },
    body: "",
  };
}

const LABEL_COLORS = ["#c2577a", "#4f7cac", "#5a9a78", "#c98a3d", "#8a63b8", "#3e9aa6", "#b5654a", "#6c7a3a"];

function pickColor(seed: string) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return LABEL_COLORS[h % LABEL_COLORS.length];
}

export async function readClient(fs: VaultFS, p: string): Promise<Client> {
  const { data, body } = parseFrontmatter(await fs.readText(p));
  const slug = basename(p).replace(/\.md$/, "");
  if (!isSafeSegment(slug)) throw new Error(`Unsafe client file name: ${p}`);
  const base = blankClient(slug, str(data.name) || slug);
  return {
    slug,
    fm: {
      ...base.fm,
      ...data,
      name: str(data.name) || base.fm.name,
      annual_budget: parseNumber(data.annual_budget),
      color: str(data.color) || base.fm.color,
      todoist_project_id: str(data.todoist_project_id),
      budget_template: str(data.budget_template),
    } as Client["fm"],
    body,
  };
}

export async function writeFunder(fs: VaultFS, f: Funder) {
  if (!isSafeSegment(f.slug)) throw new Error("Refusing to write an unsafe funder");
  await fs.writeText(`funders/${f.slug}.md`, stringifyFrontmatter(f.fm, f.body, FUNDER_ORDER));
}

export async function ensureFunder(fs: VaultFS, name: string): Promise<{ slug: string; created: boolean }> {
  const slug = slugify(name);
  if (await fs.exists(`funders/${slug}.md`)) return { slug, created: false };
  await writeFunder(fs, {
    slug,
    fm: { name, website: "", funder_type: "", contact_name: "", contact_email: "", contact_phone: "", contacts: "", notes: "" },
    body: "",
  });
  return { slug, created: true };
}

export async function writeClient(fs: VaultFS, c: Client) {
  if (!isSafeSegment(c.slug)) throw new Error("Refusing to write an unsafe client");
  await fs.writeText(`clients/${c.slug}.md`, stringifyFrontmatter(c.fm, c.body, CLIENT_ORDER));
  await fs.mkdir(`library/${c.slug}`);
}

export async function ensureClient(fs: VaultFS, name: string): Promise<{ slug: string; created: boolean }> {
  const slug = slugOrMe(name);
  if (await fs.exists(`clients/${slug}.md`)) return { slug, created: false };
  await writeClient(fs, blankClient(slug, slug === ME ? "Me" : name.trim()));
  return { slug, created: true };
}
