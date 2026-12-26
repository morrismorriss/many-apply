import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { createGrant, createLibraryItem, createNextCycle, loadVault, saveGrant } from "../src/lib/vault";
import { calendarEvents, needsAttention } from "../src/lib/stats";
import { derivedSeriesKey, nextCycleDeadline, nextCycleTitle, renewals, seriesKey, stripYears } from "../src/lib/series";
import type { Grant } from "../src/lib/model";

const grant = (over: Partial<Grant["fm"]> = {}, folder = "2026-02-pittsburgh-foundation-project-grant"): Grant => ({
  folder,
  body: "",
  lastEdited: 0,
  fm: {
    title: "Project Grant",
    client: "me",
    clients: ["me"],
    funder: "pittsburgh-foundation",
    url: "",
    type: "grant",
    series: "",
    recurrence: "none",
    status: "submitted",
    starred: false,
    amount_requested: null,
    amount_awarded: null,
    max_award: null,
    currency: "USD",
    deadline: "2026-02-01",
    deadline_type: "fixed",
    project: "",
    location: "",
    tags: [],
    submitted_on: "",
    decision_expected: "",
    decision_on: "",
    todoist_task_ids: [],
    reports: [],
    no_reporting: false,
    work_samples: [],
    library_items: [],
    documents: [],
    created: "2026-01-01",
    updated: "2026-01-01",
    status_history: [],
    time_log: [],
    ...over,
  },
});

describe("annual series", () => {
  it("groups titles that only differ by year", () => {
    expect(stripYears("Project Grant 2027")).toBe("Project Grant");
    expect(derivedSeriesKey("me", "pittsburgh-foundation", "Project Grant 2027")).toBe("me-pittsburgh-foundation-project-grant");
    expect(
      seriesKey(grant({ title: "Project Grant 2028" })),
    ).toBe(seriesKey(grant({ title: "Project Grant 2027", deadline: "2027-02-01" })));
    expect(derivedSeriesKey("me", "pittsburgh-foundation", "Project Grant")).not.toBe(
      derivedSeriesKey("lakeside", "pittsburgh-foundation", "Project Grant"),
    );
  });

  it("projects the next deadline a year on, clamping 29 February", () => {
    expect(nextCycleDeadline("2027-02-01", new Date(2026, 11, 26))).toBe("2028-02-01");
    expect(nextCycleDeadline("2028-02-29", new Date(2028, 2, 1))).toBe("2029-02-28");
    // Missed a cycle: keep going until the date is still ahead.
    expect(nextCycleDeadline("2020-05-01", new Date(2026, 5, 1))).toBe("2027-05-01");
    expect(nextCycleDeadline("", new Date())).toBeNull();
  });

  it("keeps the year in the title in step", () => {
    expect(nextCycleTitle("Project Grant 2027", 2028)).toBe("Project Grant 2028");
    expect(nextCycleTitle("Project Grant", 2028)).toBe("Project Grant");
  });

  it("projects only once a cycle is over and the next year is empty", () => {
    const today = new Date(2026, 11, 26);
    const past = grant({ deadline: "2026-02-01", status: "declined", series: "pittsburgh-foundation-project-grant", recurrence: "annual" });
    expect(renewals([past], today)).toHaveLength(1);

    const working = { ...past, fm: { ...past.fm, status: "drafting" as const } };
    expect(renewals([working], today)).toHaveLength(0);

    const next = grant({ deadline: "2027-02-01", status: "researching", series: past.fm.series, recurrence: "annual" }, "2027-02-pittsburgh-foundation-project-grant");
    expect(renewals([past, next], today)).toHaveLength(0);
  });

  it("feeds needsAttention and the calendar with a verify note", () => {
    const today = new Date(2026, 11, 26);
    const g = grant({ deadline: "2026-02-01", status: "awarded", series: "pittsburgh-foundation-project-grant", recurrence: "annual" });
    const att = needsAttention([g], today);
    expect(att.some((a) => a.kind === "renew" && a.days === 37)).toBe(true);
    const cal = calendarEvents([g], { today });
    const expected = cal.find((e) => e.kind === "next_deadline");
    expect(expected?.date).toBe("2027-02-01");
    expect(expected?.projected).toBe(true);
    expect(expected?.description).toContain("Verify");
  });
});

describe("next cycle clone", () => {
  it("copies the writing, budget and links, and clears the result", async () => {
    const fs = new MemoryFS({}, false);
    const source = await createGrant(fs, {
      title: "Project Grant 2027",
      funder: "pittsburgh-foundation",
      deadline: "2027-02-01",
      status: "awarded",
      series: "pittsburgh-foundation-project-grant",
      recurrence: "annual",
      amount_requested: 5000,
      amount_awarded: 5000,
      url: "https://example.org/apply",
      tags: ["theater"],
    }, "## Questions\n### 1. Project description (500 words)\nDraft: drafts/01-project.md\n\n## Submitted application\nLast year's submitted text\n");
    await fs.writeText(`grants/${source.folder}/drafts/01-project.md`, "Draft text\n");
    await fs.writeText(`grants/${source.folder}/budget.csv`, "category,type,line_item,quantity,rate,amount,notes\n");
    const item = await createLibraryItem(fs, "me", "Bio", "A short bio.");
    const linked = await saveGrant(fs, { ...source, fm: { ...source.fm, library_items: [item.path] } });

    const next = await createNextCycle(fs, linked, { deadline: "2028-02-01" });
    expect(next.folder).toContain("2028-02");
    expect(next.fm.title).toBe("Project Grant 2028");
    expect(next.fm.series).toBe("pittsburgh-foundation-project-grant");
    expect(next.fm.recurrence).toBe("annual");
    expect(next.fm.status).toBe("researching");
    expect(next.fm.amount_requested).toBe(5000);
    expect(next.fm.amount_awarded).toBeNull();
    expect(next.fm.submitted_on).toBe("");
    expect(next.fm.decision_on).toBe("");
    expect(next.fm.reports).toEqual([]);
    expect(next.fm.tags).toEqual(["theater"]);
    expect(next.body).toContain("## Questions");
    expect(next.body).toContain("### 1. Project description");
    expect(next.body).not.toContain("Last year's submitted text");
    expect(await fs.readText(`grants/${next.folder}/drafts/01-project.md`)).toBe("Draft text\n");
    expect(await fs.exists(`grants/${next.folder}/budget.csv`)).toBe(true);
    const linkedItem = (await loadVault(fs)).library.find((x) => x.path === item.path);
    expect(linkedItem?.fm.used_in).toContain(next.folder);
  });

  it("can start without last year's files", async () => {
    const fs = new MemoryFS({}, false);
    const source = await createGrant(fs, { title: "Project Grant", funder: "pittsburgh-foundation", deadline: "2027-02-01" });
    await fs.writeText(`grants/${source.folder}/drafts/01-a.md`, "x");
    const next = await createNextCycle(fs, source, { deadline: "2028-02-01", copyDrafts: false, copyBudget: false });
    expect(await fs.exists(`grants/${next.folder}/drafts/01-a.md`)).toBe(false);
    expect(await fs.exists(`grants/${next.folder}/budget.csv`)).toBe(false);
  });
});
