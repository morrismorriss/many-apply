import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { createGrant, grantFolderName, loadVault, parseQuestions, saveGrant, withStatus, addQuestionToBody } from "../src/lib/vault";
import { needsAttention, toICS, calendarEvents, dashboardNumbers } from "../src/lib/stats";
import { sampleVault } from "../src/lib/sample";
import { suggestFor } from "../src/lib/library";

describe("vault", () => {
  it("creates, renames and loads grants", async () => {
    const fs = new MemoryFS({}, false);
    const g = await createGrant(fs, { title: "Project Grant", funder: "pittsburgh-foundation", deadline: "2027-02-01" });
    expect(g.folder).toBe("2027-02-pittsburgh-foundation-project-grant");
    const moved = await saveGrant(fs, { ...g, fm: withStatus({ ...g.fm, deadline: "2027-03-05" }, "planning") });
    expect(moved.folder).toBe("2027-03-pittsburgh-foundation-project-grant");
    const v = await loadVault(fs);
    expect(v.grants).toHaveLength(1);
    expect(v.grants[0].fm.status_history.map((h) => h.status)).toEqual(["researching", "planning"]);
    expect(v.clients[0].slug).toBe("me");
  });
  it("folder names", () => {
    expect(grantFolderName({ deadline: "2027-02-01", funder: "pittsburgh-foundation", title: "Project Grant" })).toBe("2027-02-pittsburgh-foundation-project-grant");
    expect(grantFolderName({ funder: "x", title: "Y" })).toBe("rolling-x-y");
  });
  it("refuses to recreate a folder after a rename", async () => {
    const fs = new MemoryFS({}, false);
    const g = await createGrant(fs, { title: "Project Grant", funder: "pittsburgh-foundation", deadline: "2027-02-01" });
    const moved = await saveGrant(fs, { ...g, fm: { ...g.fm, deadline: "2027-03-05" } });
    await expect(saveGrant(fs, { ...g, fm: { ...g.fm, deadline: "2027-04-05" } })).rejects.toThrow(/missing/i);
    const v = await loadVault(fs);
    expect(v.grants).toHaveLength(1);
    expect(v.grants[0].folder).toBe(moved.folder);
    expect(await fs.exists(`grants/${g.folder}`)).toBe(false);
  });
  it("renames when the new title is a prefix of the old one", async () => {
    const fs = new MemoryFS({}, false);
    const g = await createGrant(fs, { title: "Project Grant", funder: "pittsburgh-foundation", deadline: "2027-02-01" });
    const moved = await saveGrant(fs, { ...g, fm: { ...g.fm, title: "Project" } });
    expect(moved.folder).toBe("2027-02-pittsburgh-foundation-project");
    expect(await fs.exists(`grants/${g.folder}`)).toBe(false);
  });
  it("parses questions", () => {
    const qs = parseQuestions("## Questions\n### 1. Project description (500 words)\nDraft: drafts/01-project-description.md\n### 2. Short answer (1,000 characters)\n## Notes\n### Not a question");
    expect(qs).toEqual([
      { number: "1", title: "Project description", limit: 500, limitUnit: "words", draft: "drafts/01-project-description.md" },
      { number: "2", title: "Short answer", limit: 1000, limitUnit: "characters", draft: null },
    ]);
    const body = addQuestionToBody("## Eligibility\n\n## Questions\n### 1. A\nDraft: drafts/01-a.md\n\n## Notes\nx\n", { title: "2. B", limit: 100, unit: "words", draft: "drafts/02-b.md" });
    expect(parseQuestions(body).map((q) => q.title)).toEqual(["A", "B"]);
    expect(body).toContain("## Notes\nx");
  });
  it("loads the sample vault and computes attention", async () => {
    const today = new Date(2026, 10, 22);
    const fs = new MemoryFS(sampleVault(today).files, false);
    const v = await loadVault(fs);
    expect(v.grants.length).toBe(14);
    const att = needsAttention(v.grants, today);
    expect(att.some((a) => a.kind === "due")).toBe(true);
    expect(att.some((a) => a.kind === "renew")).toBe(true);
    expect(att.some((a) => a.kind === "noreports")).toBe(true);
    expect(att.some((a) => a.kind === "decision")).toBe(true);
    expect(att.some((a) => a.kind === "report")).toBe(true);
    const n = dashboardNumbers(v.grants, today);
    expect(n.active).toBeGreaterThan(0);
    const cal = calendarEvents(v.grants, { today });
    expect(cal.some((e) => e.kind === "next_deadline" && e.projected && e.description?.includes("Verify"))).toBe(true);
    expect(toICS(cal)).toContain("BEGIN:VEVENT");
    const s = suggestFor("Artist bio", v.library, "me");
    expect(s[0].item.path.startsWith("me/")).toBe(true);
    expect(suggestFor("Mission and history", v.library, "me").every((x) => !x.item.path.startsWith("lakeside"))).toBe(true);
  });
});
