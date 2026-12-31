import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { VaultGuard } from "../src/lib/guard";
import { mergeRecord } from "../src/lib/merge";
import { initVault, loadVault, saveGrant, writeClient } from "../src/lib/vault";

const rec = (fields: string, body = "Hello") => `---\n${fields}\n---\n\n${body}\n`;

describe("combining two edits of a record", () => {
  const base = rec("name: A\nemail: a@x.org\ntags: [one]");

  it("keeps changes to different fields and the text", () => {
    const r = mergeRecord(base, rec("name: B\nemail: a@x.org\ntags: [one]"), rec("name: A\nemail: new@x.org\ntags: [one]\nextra: kept", "Changed"));
    expect(r.conflict).toBe(false);
    for (const s of ["name: B", "email: new@x.org", "extra: kept", "Changed"]) expect(r.text).toContain(s);
  });
  it("lets either side clear a field", () => {
    expect(mergeRecord(base, base, rec("name: A\ntags: [one]")).text).not.toContain("a@x.org");
    const r = mergeRecord(base, rec("name: A\nemail:\ntags: [one]"), rec("name: Z\nemail: a@x.org\ntags: [one]"));
    expect(r).toEqual({ text: rec("name: Z\nemail:\ntags: [one]"), conflict: false });
  });
  it("prefers the app's value and says so when both changed one field", () => {
    const r = mergeRecord(base, rec("name: B"), rec("name: C"));
    expect(r.conflict).toBe(true);
    expect(r.text).toContain("name: B");
  });
  it("isn't a conflict when both made the same change, or only the app's own fields and empties differ", () => {
    expect(mergeRecord(base, rec("name: B"), rec("name: B\nphone:")).conflict).toBe(false);
    expect(mergeRecord(rec("n: 1\nupdated: 2026-01-01"), rec("n: 1\nupdated: 2026-01-03"), rec("n: 1\nupdated: 2026-01-02")).conflict).toBe(false);
  });
  it("doesn't treat an unreadable file as every field being cleared", () => {
    for (const broken of ["", "---\nname: [oops\n---\n", "no frontmatter"]) {
      expect(mergeRecord(base, base, broken)).toEqual({ text: base, conflict: true });
    }
  });
});

async function open() {
  const fs = new MemoryFS(undefined, false);
  await initVault(fs);
  await fs.writeText("grants/2027-02-fund-project/grant.md", rec("title: Project\nfunder: fund\ndeadline: 2027-02-01\namount_requested: 100\nmine: x"));
  await fs.writeText("clients/lake.md", rec("name: Lake\nwebsite: a.org"));
  const merges: (string | null)[] = [];
  /** A change made by something other than the app. */
  const outside = fs.writeText.bind(fs);
  const guard = new VaultGuard(fs, (_p, kept) => merges.push(kept));
  const load = async () => {
    const r = await guard.load(loadVault);
    r.commit();
    return r.data;
  };
  return { fs, guard, outside, merges, load, data: await load() };
}
const swap = async (fs: MemoryFS, p: string, a: string, b: string) => (await fs.readText(p)).replace(a, b);

describe("saving a record the app loaded earlier", () => {
  it("keeps an outside change to an application, through several saves and a folder rename", async () => {
    const { fs, outside, merges, data } = await open();
    const p = "grants/2027-02-fund-project/grant.md";
    await outside(p, (await swap(fs, p, "amount_requested: 100", "amount_requested: 999")).replace("Hello", "Outside notes"));
    let g = data.grants[0];
    g = await saveGrant(fs, { ...g, fm: { ...g.fm, location: "Pittsburgh" } });
    g = await saveGrant(fs, { ...g, fm: { ...g.fm, starred: true } });
    g = await saveGrant(fs, { ...g, fm: { ...g.fm, deadline: "2027-05-01" } });
    expect(g.folder).toContain("2027-05");
    const text = await fs.readText(`grants/${g.folder}/grant.md`);
    for (const s of ["amount_requested: 999", "Outside notes", "location: Pittsburgh", "starred: true", "deadline: 2027-05-01", "mine: x"]) expect(text).toContain(s);
    expect(merges.every((k) => k === null)).toBe(true);
  });

  it("keeps the other version in the trash when both changed one field, once", async () => {
    const { fs, outside, merges, data } = await open();
    await outside("clients/lake.md", rec("name: Theirs\nwebsite: a.org"));
    const c = data.clients.find((x) => x.slug === "lake")!;
    await writeClient(fs, { ...c, fm: { ...c.fm, name: "Mine" } });
    await writeClient(fs, { ...c, fm: { ...c.fm, name: "Mine 2" } });
    const kept = merges.filter((k) => k !== null);
    expect(kept).toHaveLength(1);
    expect(await fs.readText(kept[0]!)).toContain("name: Theirs");
    expect(await fs.readText("clients/lake.md")).toContain("name: Mine 2");
  });

  it("still notices the change if a reload has read it but isn't on screen yet", async () => {
    const { fs, guard, outside, data } = await open();
    await outside("clients/lake.md", rec("name: Lake\nwebsite: new.org"));
    await guard.load(loadVault); // never committed
    const c = data.clients.find((x) => x.slug === "lake")!;
    await writeClient(fs, { ...c, fm: { ...c.fm, mission: "Theater" } });
    expect(await fs.readText("clients/lake.md")).toContain("website: new.org");
  });

  it("writes nothing when the file can't be read", async () => {
    const { fs, data } = await open();
    const read = fs.readText.bind(fs);
    const before = await read("clients/lake.md");
    fs.readText = () => Promise.reject(new Error("not downloaded"));
    await expect(writeClient(fs, data.clients.find((x) => x.slug === "lake")!)).rejects.toThrow("not downloaded");
    expect(await read("clients/lake.md")).toBe(before);
  });
});

describe("telling the app's changes from others'", () => {
  it("ignores its own saves, renames and deletes, and notices the rest", async () => {
    const { fs, guard, outside, data } = await open();
    const c = data.clients.find((x) => x.slug === "lake")!;
    await writeClient(fs, { ...c, fm: { ...c.fm, name: "New" } });
    await fs.rename("clients/lake.md", "clients/lake2.md");
    expect(await guard.changedOutside(["clients/lake.md", "clients/lake2.md", "clients/me.md"])).toBe(false);
    await fs.remove("clients/lake2.md");
    expect(await guard.changedOutside(["clients/lake2.md"])).toBe(false);
    await outside("clients/me.md", "changed");
    expect(await guard.changedOutside(["clients/me.md"])).toBe(true);
    expect(await guard.changedOutside(["grants/x/drafts/new.md"])).toBe(false);
    expect(await guard.changedOutside(["/private/vault/clients/me2.md"])).toBe(true);
    await outside("grants/x/drafts/new.md", "hi");
    expect(await guard.changedOutside(["grants/x/drafts/new.md"])).toBe(true);
  });
});
