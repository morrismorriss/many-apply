import { parseFrontmatter, stringifyFrontmatter } from "./frontmatter";

/** Fields the app works out for itself, so a difference in them isn't someone's edit. */
const DERIVED = ["updated", "word_count"];

/** A value to compare, with every kind of empty treated alike: `tags:`, `tags: []` and no tags at all. */
function plain(v: unknown): unknown {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v)) return v.length ? v.map(plain) : null;
  if (typeof v === "object") {
    const kept = Object.entries(v).map(([k, x]) => [k, plain(x)] as const).filter(([, x]) => x !== null);
    return Object.fromEntries(kept.sort(([a], [b]) => a.localeCompare(b)));
  }
  return v;
}
const same = (a: unknown, b: unknown) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/**
 * Combine two edits of one record. `base` is what the app had loaded, `mine` what it wants to save, and `theirs`
 * what's in the file now. Each field, and the text below the fields, comes from whichever side changed it. If both
 * changed the same thing differently, or a side can't be read as a record, `mine` wins and `conflict` is true.
 */
export function mergeRecord(base: string | undefined, mine: string, theirs: string): { text: string; conflict: boolean } {
  const m = parseFrontmatter(mine);
  const t = parseFrontmatter(theirs);
  const b = parseFrontmatter(base ?? "");
  if ([m, t, b].some((x) => !Object.keys(x.data).length)) return { text: mine, conflict: mine !== theirs };

  let conflict = false;
  const pick = <T>(was: T, my: T, their: T): T => {
    if (same(my, their) || same(their, was)) return my;
    if (same(my, was)) return their;
    conflict = true;
    return my;
  };
  const data: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(m.data), ...Object.keys(t.data)])) {
    data[k] = DERIVED.includes(k) ? (m.data[k] ?? t.data[k]) : pick(b.data[k], m.data[k], t.data[k]);
  }
  const body = pick(b.body.trim(), m.body.trim(), t.body.trim()) === m.body.trim() ? m.body : t.body;
  if (body !== m.body && t.data.word_count !== undefined) data.word_count = t.data.word_count;
  return { text: stringifyFrontmatter(data, body, Object.keys(data)), conflict };
}
