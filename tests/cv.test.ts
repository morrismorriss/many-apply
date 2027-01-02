import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { createGrant } from "../src/lib/vault";
import { normalizeGrantForTest } from "./helpers";

describe("CV builder", () => {
  it("round-trips the cv file and reads hand-typed lines", async () => {
    const { parseCv, stringifyCv } = await import("../src/lib/cv");
    const text = `---\nname: Jamie Rivera\nemail: j@example.org\n---\n\n## Education\n- 2015 | MFA, Carnegie Mellon\n- 2010–2012 BA, Oberlin\n\n## Press\nReview in the Post-Gazette\n`;
    const cv = parseCv(text, "me", "Me");
    expect(cv.name).toBe("Jamie Rivera");
    expect(cv.sections[0].entries).toEqual([{ year: "2015", text: "MFA, Carnegie Mellon" }, { year: "2010–2012", text: "BA, Oberlin" }]);
    expect(cv.sections[1].entries).toEqual([{ year: "", text: "Review in the Post-Gazette" }]);
    expect(parseCv(stringifyCv(cv), "me", "Me")).toEqual(cv);
  });

  it("adds awarded applications by itself, remembers ones taken off, and can add them back", async () => {
    const { blankCv, syncAwards, removeEntry, addAwardBack, leftOffAwards, stringifyCv, parseCv, buildCvDocx, cvText } = await import("../src/lib/cv");
    const { loadVault, saveGrant } = await import("../src/lib/vault");
    const fs = new MemoryFS();
    await fs.writeText("clients/me.md", "---\nname: Me\n---\n");
    await createGrant(fs, { title: "Project Grant", funder: "pittsburgh-foundation", deadline: "2026-03-01", status: "awarded", amount_awarded: 5000, decision_on: "2026-05-01" } as never);
    await createGrant(fs, { title: "Hambidge Residency", funder: "hambidge", deadline: "2025-09-01", status: "awarded", type: "residency" } as never);
    await createGrant(fs, { title: "Lost one", funder: "x", deadline: "2026-01-01", status: "declined" } as never);
    let data = await loadVault(fs);
    const name = (s: string) => (s === "pittsburgh-foundation" ? "Pittsburgh Foundation" : s === "hambidge" ? "Hambidge Center" : s);

    // A line typed by hand before awards were automatic is linked, not duplicated.
    const start = blankCv("me", "Jamie");
    start.sections[1].entries.push({ year: "2026", text: "Project Grant, Pittsburgh Foundation" });
    let cv = syncAwards(start, data.grants, name);
    const grantsSec = cv.sections.find((x) => x.title === "Grants and awards")!;
    const resSec = cv.sections.find((x) => x.title === "Residencies and fellowships")!;
    expect(grantsSec.entries).toHaveLength(1);
    expect(grantsSec.entries[0].source).toMatch(/^grant:/);
    expect(resSec.entries.map((e) => e.text)).toEqual(["Hambidge Residency, Hambidge Center"]);
    expect(syncAwards(cv, data.grants, name)).toBe(cv); // nothing more to do

    // The link survives the file round trip.
    expect(parseCv(stringifyCv(cv), "me", "Me").sections).toEqual(cv.sections);

    // Removing an award leaves it off, even after another sync, until it's added back.
    const ri = cv.sections.indexOf(resSec);
    cv = removeEntry(cv, ri, 0);
    expect(cv.leftOff).toHaveLength(1);
    cv = syncAwards(cv, data.grants, name);
    expect(cv.sections[ri].entries).toHaveLength(0);
    expect(leftOffAwards(cv, data.grants).map((g) => g.fm.title)).toEqual(["Hambidge Residency"]);
    expect(parseCv(stringifyCv(cv), "me", "Me").leftOff).toEqual(cv.leftOff);
    cv = addAwardBack(cv, cv.leftOff[0], data.grants, name);
    expect(cv.leftOff).toEqual([]);
    expect(cv.sections[ri].entries.map((e) => e.text)).toEqual(["Hambidge Residency, Hambidge Center"]);

    // An application that's no longer awarded comes off, unless its wording was edited by hand.
    const hambidge = data.grants.find((g) => g.fm.title === "Hambidge Residency")!;
    await saveGrant(fs, { ...hambidge, fm: { ...hambidge.fm, status: "declined" } });
    const project = data.grants.find((g) => g.fm.title === "Project Grant")!;
    const gi = cv.sections.findIndex((x) => x.title === "Grants and awards");
    cv.sections[gi].entries[0] = { ...cv.sections[gi].entries[0], text: "Project Grant, Pittsburgh Foundation ($5,000)" };
    await saveGrant(fs, { ...project, fm: { ...project.fm, status: "submitted" } });
    data = await loadVault(fs);
    cv = syncAwards(cv, data.grants, name);
    expect(cv.sections[ri].entries).toHaveLength(0);
    expect(cv.sections[gi].entries).toEqual([{ year: "2026", text: "Project Grant, Pittsburgh Foundation ($5,000)" }]);

    expect(cvText(cv)).toContain("2026  Project Grant, Pittsburgh Foundation ($5,000)");
    const JSZip = (await import("jszip")).default;
    const xml = await (await JSZip.loadAsync(await buildCvDocx(cv))).file("word/document.xml")!.async("string");
    expect(xml).toContain("Project Grant");
    expect(xml).not.toContain("Selected works");
    expect(xml).not.toContain("grant:");
  });

  it("re-links an award whose application folder was renamed", async () => {
    const { blankCv, syncAwards } = await import("../src/lib/cv");
    const g = (folder: string) => ({ folder, fm: normalizeGrantForTest({ title: "Project Grant", funder: "pf", status: "awarded", deadline: "2026-03-01", client: "me" }), body: "", lastEdited: 0 }) as never;
    const name = () => "Pittsburgh Foundation";
    const cv = syncAwards(blankCv("me", "J"), [g("2026-03-pf-project-grant")], name);
    const after = syncAwards(cv, [g("2026-04-pf-project-grant")], name);
    const all = after.sections.flatMap((s) => s.entries);
    expect(all).toHaveLength(1);
    expect(all[0].source).toBe("grant:2026-04-pf-project-grant");
  });

  it("suggests work samples that aren't on the CV", async () => {
    const { blankCv, cvSuggestions } = await import("../src/lib/cv");
    const { normalizeSample } = await import("../src/lib/samples");
    const samples = [normalizeSample({ title: "River Suite", year: "2025", medium: "Oil on canvas" }, "me/river.md", ""), normalizeSample({ title: "Other", year: "2024" }, "lake/o.md", "")];
    expect(cvSuggestions(blankCv("me", "J"), samples)).toEqual([{ section: "Selected works", entry: { year: "2025", text: "*River Suite*, Oil on canvas" } }]);
  });
});

describe("CV: freelance grant writing", () => {
  it("puts awards won for clients on my CV, and only a client's own awards on theirs", async () => {
    const { blankCv, syncAwards, removeEntry, leftOffAwards, FREELANCE_SECTION } = await import("../src/lib/cv");
    const g = (folder: string, raw: Record<string, unknown>) => ({ folder, fm: normalizeGrantForTest({ funder: "pca", status: "awarded", deadline: "2026-03-01", ...raw }), body: "", lastEdited: 0 }) as never;
    const grants = [
      g("a", { title: "Project Grant", client: "me" }),
      g("b", { title: "Arts Education Grant", client: "lake", amount_awarded: 12000 }),
      g("c", { title: "Capacity Grant", client: "lake", status: "declined" }),
    ];
    const funder = () => "Pennsylvania Council on the Arts";
    const client = (s: string) => (s === "lake" ? "Lakeside Youth Theater" : "Me");

    let mine = syncAwards(blankCv("me", "Jamie"), grants, funder, client);
    const free = mine.sections.find((s) => s.title === FREELANCE_SECTION)!;
    expect(free.entries.map((e) => e.text)).toEqual(["Arts Education Grant, Pennsylvania Council on the Arts, for Lakeside Youth Theater ($12,000)"]);
    expect(mine.sections.find((s) => s.title === "Grants and awards")!.entries.map((e) => e.text)).toEqual(["Project Grant, Pennsylvania Council on the Arts"]);

    // Taking one off works the same as any award.
    mine = removeEntry(mine, mine.sections.indexOf(free), 0);
    mine = syncAwards(mine, grants, funder, client);
    expect(mine.sections.find((s) => s.title === FREELANCE_SECTION)!.entries).toHaveLength(0);
    expect(leftOffAwards(mine, grants).map((x) => x.fm.title)).toEqual(["Arts Education Grant"]);

    // The client's own CV lists it as their grant, with no Freelance section.
    const theirs = syncAwards(blankCv("lake", "Lakeside"), grants, funder, client);
    expect(theirs.sections.some((s) => s.title === FREELANCE_SECTION)).toBe(false);
    expect(theirs.sections.flatMap((s) => s.entries).map((e) => e.text)).toEqual(["Arts Education Grant, Pennsylvania Council on the Arts"]);
  });
});
