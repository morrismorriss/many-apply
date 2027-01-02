import { parseFrontmatter, stringifyFrontmatter } from "../frontmatter";
import { basename, isSafeRelPath, joinPath, type VaultFS } from "../fs/types";
import { type LibraryItem } from "../model";
import { asArray, slugify, str, wordCount } from "../util";
import { renameGrantReferences } from "../move";

export const LIB_ORDER = ["title", "tags", "word_count", "used_in"];

export async function readLibrary(fs: VaultFS, p: string): Promise<LibraryItem> {
  const { data, body } = parseFrontmatter(await fs.readText(p));
  const rel = p.replace(/^library\//, "");
  return {
    path: rel,
    fm: {
      ...data,
      title: str(data.title) || basename(rel).replace(/\.md$/, "").replace(/-/g, " "),
      tags: asArray(data.tags),
      word_count: wordCount(body),
      used_in: asArray(data.used_in),
    },
    body,
  };
}

export async function writeLibrary(fs: VaultFS, item: LibraryItem) {
  if (!isSafeRelPath(item.path)) throw new Error("Refusing to write an unsafe library path");
  const fm = { ...item.fm, word_count: wordCount(item.body) };
  await fs.writeText(`library/${item.path}`, stringifyFrontmatter(fm, item.body, LIB_ORDER));
}

export async function createLibraryItem(fs: VaultFS, folder: string, title: string, body = "", tags: string[] = []) {
  if (!isSafeRelPath(folder)) throw new Error("Refusing to write outside the library");
  let name = slugify(title);
  let i = 2;
  while (await fs.exists(`library/${joinPath(folder, name)}.md`)) name = `${slugify(title)}-${i++}`;
  const item: LibraryItem = {
    path: `${joinPath(folder, name)}.md`,
    fm: { title, tags, word_count: wordCount(body), used_in: [] },
    body,
  };
  await writeLibrary(fs, item);
  return item;
}

export async function moveLibraryItem(fs: VaultFS, path: string, toFolder: string): Promise<string> {
  if (!isSafeRelPath(path) || !isSafeRelPath(toFolder)) throw new Error("Refusing to move outside the library");
  let dest = joinPath(toFolder, basename(path));
  let i = 2;
  while (await fs.exists(`library/${dest}`)) dest = joinPath(toFolder, basename(path).replace(/\.md$/, `-${i++}.md`));
  await fs.rename(`library/${path}`, `library/${dest}`);
  await renameGrantReferences(fs, "library_items", path, dest);
  return dest;
}

/** Undo recordUsedIn, when an answer is taken off an application. */
export async function removeUsedIn(fs: VaultFS, item: LibraryItem, grantFolder: string): Promise<LibraryItem> {
  if (!item.fm.used_in.includes(grantFolder)) return item;
  const next = { ...item, fm: { ...item.fm, used_in: item.fm.used_in.filter((u) => u !== grantFolder) } };
  await writeLibrary(fs, next);
  return next;
}

/** Record that a library item was used in a grant. */
export async function recordUsedIn(fs: VaultFS, item: LibraryItem, grantFolder: string): Promise<LibraryItem> {
  if (item.fm.used_in.includes(grantFolder)) return item;
  const next = { ...item, fm: { ...item.fm, used_in: [...item.fm.used_in, grantFolder] } };
  await writeLibrary(fs, next);
  return next;
}
