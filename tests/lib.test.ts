import { describe, expect, it } from "vitest";
import { parseFrontmatter, stringifyFrontmatter } from "../src/lib/frontmatter";
import { findAmounts, findDates, parseDate } from "../src/lib/extract";
import { budgetTotals, parseBudgetCsv, stringifyBudgetCsv } from "../src/lib/budget";
import { MemoryFS } from "../src/lib/fs/memory";
import { createGrant, grantFolderName, loadVault, parseQuestions, saveGrant, withStatus, addQuestionToBody, normalizeGrant } from "../src/lib/vault";
const normalizeGrantForTest = (raw: Record<string, unknown>) => normalizeGrant(raw, "x");
import { autoMapping, buildPreview, readCsv, runImport, undoImport, guessStatus } from "../src/lib/csvImport";
import { needsAttention, toICS, calendarEvents, dashboardNumbers } from "../src/lib/stats";
import { sampleVault } from "../src/lib/sample";
import { suggestFor } from "../src/lib/library";

describe("frontmatter", () => {
  it("round-trips the spec's grant format", () => {
    const text = `---
title: Project Grant 2027
client: me
amount_requested: 5000
amount_awarded:
deadline: 2027-02-01
tags: [theater, individual-artist]
reports:
  - {title: Interim report, due: 2027-09-01, submitted_on: , todoist_task_id: , notes: "From award email"}
status_history:
  - {status: researching, date: 2026-11-22}
---

## Eligibility
`;
    const { data, body } = parseFrontmatter<{ deadline: string; amount_awarded: unknown; reports: { notes: string; submitted_on: unknown }[] }>(text);
    expect(data.deadline).toBe("2027-02-01");
    expect(data.amount_awarded).toBeNull();
    expect(data.reports[0].notes).toBe("From award email");
    expect(data.reports[0].submitted_on).toBeNull();
    const out = stringifyFrontmatter(data, body);
    expect(out).toContain("amount_awarded:\n");
    expect(out).toContain("  - {title: Interim report, due: 2027-09-01, submitted_on:, todoist_task_id:, notes: From award email}");
    expect(parseFrontmatter(out).data).toEqual(data);
  });
  it("quotes risky strings", () => {
    const out = stringifyFrontmatter({ notes: "a: b, c", t: "yes", u: "https://x.org/a?b=c" }, "");
    expect(parseFrontmatter(out).data).toEqual({ notes: "a: b, c", t: "yes", u: "https://x.org/a?b=c" });
  });
});

describe("pattern matching", () => {
  it("parses the accepted date formats", () => {
    expect(parseDate("2027-02-01")).toBe("2027-02-01");
    expect(parseDate("2/1/2027")).toBe("2027-02-01");
    expect(parseDate("2/1/2027", "dayfirst")).toBe("2027-01-02");
    expect(parseDate("Feb 1 2027")).toBe("2027-02-01");
    expect(parseDate("February 1, 2027")).toBe("2027-02-01");
    expect(parseDate("1 February 2027")).toBe("2027-02-01");
    expect(parseDate("February 1, 2027 10:00 AM")).toBe("2027-02-01");
    expect(parseDate("13/2/2027")).toBe("2027-02-13");
    expect(parseDate("nope")).toBeNull();
  });
  it("finds deadlines and amounts in pasted text", () => {
    const t = "Applications are due February 1, 2027 at 5pm. Awards of up to $5,000 are available. Decisions announced May 15, 2027. Total pool $1.5 million.";
    const ds = findDates(t, new Date(2026, 10, 22));
    expect(ds[0]).toMatchObject({ iso: "2027-02-01", label: "deadline" });
    expect(ds.find((d) => d.iso === "2027-05-15")?.label).toBe("decision");
    const as = findAmounts(t);
    expect(as[0]).toMatchObject({ value: 5000, label: "max_award" });
    expect(as.map((a) => a.value)).toContain(1500000);
    expect(findAmounts("grants of $10k")[0].value).toBe(10000);
  });
});

describe("budget", () => {
  it("parses, totals and writes budget.csv", () => {
    const lines = parseBudgetCsv("category,type,line_item,quantity,rate,amount,notes\nSpace,Expense,Rehearsal,3,150,,\nArtist fees,Expense,Fee,,,1000,\nOther,Income,Tickets,,,200,\n");
    const t = budgetTotals(lines);
    expect(t.expenses).toBe(1450);
    expect(t.income).toBe(200);
    expect(t.gap).toBe(1250);
    const csv = stringifyBudgetCsv(lines, { totals: true });
    expect(csv).toContain("TOTAL EXPENSES");
    expect(parseBudgetCsv(csv)).toHaveLength(3);
  });
});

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

describe("csv import", () => {
  it("maps, previews, imports and undoes", async () => {
    const fs = new MemoryFS({}, false);
    const csv = readCsv("﻿Grant Name;Organization;Due Date;Amount;Stage;Tags;Link\nProject Grant;Pittsburgh Foundation;February 1, 2027;$5,000;Won;theater; individual\nNo date;Foo;someday;;Rejected;;\n;Bar;2027-01-01;;;;\n");
    expect(csv.delimiter).toBe(";");
    const m = autoMapping(csv);
    expect(m.columns).toMatchObject({ "Grant Name": "title", Organization: "funder", "Due Date": "deadline", Amount: "amount_requested", Stage: "status", Link: "url" });
    expect(m.statuses).toMatchObject({ Won: "awarded", Rejected: "declined", "": "researching" });
    const prev = buildPreview(csv, m, []);
    expect(prev[0].fm).toMatchObject({ title: "Project Grant", deadline: "2027-02-01", amount_requested: 5000, status: "awarded" });
    expect(prev[1].warnings[0]).toMatch(/Can't read deadline/);
    expect(prev[2].error).toBe("Missing title");
    const log = await runImport(fs, prev, m, "x.csv");
    expect(log.created).toHaveLength(2);
    expect(log.skipped).toHaveLength(1);
    let v = await loadVault(fs);
    expect(v.grants).toHaveLength(2);
    expect(v.funders.map((f) => f.fm.name)).toContain("Pittsburgh Foundation");
    // duplicates
    const prev2 = buildPreview(csv, m, v.grants);
    expect(prev2[0].duplicateOf).toBeTruthy();
    await undoImport(fs, log);
    v = await loadVault(fs);
    expect(v.grants).toHaveLength(0);
    expect(v.funders).toHaveLength(0);
  });
  it("guesses statuses", () => {
    expect(guessStatus("Sent")).toBe("submitted");
    expect(guessStatus("In progress")).toBe("drafting");
    expect(guessStatus("No")).toBe("declined");
  });
});

import JSZip from "jszip";
import { createSample, duplicateSample, kindForFile, kindForUrl, normalizeSample, sampleCaption, samplesForClient } from "../src/lib/samples";
import { buildReviewDocx, draftParagraphs, reviewDocumentXml } from "../src/lib/reviewExport";

describe("work samples", () => {
  it("works out the kind from a file name or link", () => {
    expect(kindForFile("Still 03.JPG")).toBe("image");
    expect(kindForFile("reel.mov")).toBe("video");
    expect(kindForFile("quartet.flac")).toBe("audio");
    expect(kindForFile("pages.pdf")).toBe("document");
    expect(kindForUrl("https://vimeo.com/123")).toBe("video");
    expect(kindForUrl("https://artist.bandcamp.com/track/x")).toBe("audio");
    expect(kindForUrl("https://example.org")).toBe("link");
    expect(normalizeSample({ file: "a.mp3" }, "me/a.md", "").fm.kind).toBe("audio");
    expect(normalizeSample({ kind: "image", file: "a.mp3" }, "me/a.md", "").fm.kind).toBe("image");
  });

  it("writes a caption for an application's sample list", () => {
    const s = normalizeSample({ title: "River Suite", year: 2024, medium: "Oil on linen", dimensions: "24 x 36 in." }, "me/river.md", "");
    expect(sampleCaption(s)).toBe("River Suite (2024). Oil on linen, 24 x 36 in.");
    expect(sampleCaption(normalizeSample({ title: "Reel" }, "me/reel.md", ""))).toBe("Reel.");
  });

  it("copies the file into the vault, loads it back, and keeps clients apart", async () => {
    const fs = new MemoryFS(sampleVault().files, false);
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const s = await createSample(fs, "me", { title: "Still 03", file: { name: "IMG_0003.JPG", copyTo: (dest) => fs.writeBytes(dest, bytes) } });
    expect(s.path).toBe("me/still-03.md");
    expect(s.fm.file).toBe("still-03.jpg");
    expect(s.fm.kind).toBe("image");
    expect(Array.from(await fs.readBytes("samples/me/still-03.jpg"))).toEqual([1, 2, 3, 4]);
    // A second sample with the same title gets its own names.
    const s2 = await createSample(fs, "me", { title: "Still 03", file: { name: "other.png", copyTo: (dest) => fs.writeBytes(dest, bytes) } });
    expect(s2.path).toBe("me/still-03-2.md");

    const copy = await duplicateSample(fs, s, "lakeside-youth-theater");
    expect(copy.path).toBe("lakeside-youth-theater/still-03.md");
    expect(await fs.exists("samples/lakeside-youth-theater/still-03.jpg")).toBe(true);

    const data = await loadVault(fs);
    expect(data.samples.find((x) => x.path === "me/still-03.md")?.fm.file).toBe("still-03.jpg");
    const forMe = samplesForClient(data.samples, "me").map((x) => x.path);
    expect(forMe).toContain("me/still-03.md");
    expect(forMe.some((p) => p.startsWith("lakeside-youth-theater/"))).toBe(false);
  });

  it("keeps used_in pointing at the grant when its folder is renamed", async () => {
    const fs = new MemoryFS(sampleVault().files, false);
    const data = await loadVault(fs);
    const g = data.grants.find((x) => x.fm.work_samples.length > 0)!;
    expect(g.fm.work_samples).toContain("me/prodigy-reading-excerpt.md");
    const sample = data.samples.find((x) => x.path === "me/prodigy-reading-excerpt.md")!;
    expect(sample.fm.used_in).toContain(g.folder);
    const moved = await saveGrant(fs, { ...g, fm: { ...g.fm, deadline: "2031-05-01" } });
    expect(moved.folder).not.toBe(g.folder);
    const after = (await loadVault(fs)).samples.find((x) => x.path === sample.path)!;
    expect(after.fm.used_in).toContain(moved.folder);
    expect(after.fm.used_in).not.toContain(g.folder);
  });
});

describe("client review export", () => {
  const grant = (body = "") => ({
    folder: "2027-02-pittsburgh-foundation-project-grant",
    fm: normalizeGrantForTest({ title: "Project Grant & Friends", funder: "pittsburgh-foundation", amount_requested: 5000, deadline: "2027-02-01" }),
    body,
    lastEdited: 0,
  });

  it("turns drafts into Word paragraphs, lists and inline styles", () => {
    const xml = draftParagraphs("First **bold** and *soft*.\nSame paragraph.\n\n- one\n- two\n\n## A heading");
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("<w:i/>");
    expect(xml).toContain("<w:br/>");
    expect((xml.match(/ListParagraph/g) ?? []).length).toBe(2);
    expect(xml).toContain(">A heading<");
  });

  it("includes every question with its limit, and escapes text", async () => {
    const xml = reviewDocumentXml({
      grant: grant(),
      clientName: "Me",
      funderName: "The Pittsburgh Foundation",
      questions: [
        { number: "1", title: "Project description", limit: 3, limitUnit: "words", draft: "drafts/01.md", text: "# Project description\n\nRock < roll & four words" },
        { number: "2", title: "Bio", limit: 150, limitUnit: "words", draft: null, text: "" },
      ],
      samples: [normalizeSample({ title: "Reel", year: "2025", url: "https://vimeo.com/1" }, "me/reel.md", "Two minutes.")],
      budget: { expenses: 6000, income: 1000, inKind: 0, gap: 5000 } as never,
      today: new Date(2026, 10, 22),
    });
    expect(xml).toContain("Project Grant &amp; Friends");
    expect(xml).toContain("Rock &lt; roll &amp; four words");
    expect(xml).toContain("over the limit");
    expect(xml.match(/>1\. Project description</g)?.length).toBe(1);
    expect(xml).not.toContain(">Project description<");
    expect(xml).toContain("No draft yet.");
    expect(xml).toContain("Reel (2025).");
    expect(xml).toContain("Budget summary");
    // eslint-disable-next-line no-control-regex -- checks that control characters are gone
    expect(xml).not.toMatch(/[\u0000-\u0008]/);

    const zip = await JSZip.loadAsync(
      await buildReviewDocx({ grant: grant(), clientName: "Me", funderName: "", questions: [], samples: [], budget: null }),
    );
    for (const f of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/_rels/document.xml.rels", "docProps/core.xml"])
      expect(zip.file(f), f).not.toBeNull();
  });
});

describe("adding a file to a link-only sample", () => {
  it("uploads, then replaces, sending the old file to trash", async () => {
    const { setSampleFile } = await import("../src/lib/samples");
    const { trash } = await import("../src/lib/vault");
    const fs = new MemoryFS(sampleVault().files, false);
    const s = (await loadVault(fs)).samples.find((x) => x.path === "me/made-men-podcast.md")!;
    expect(s.fm.file).toBe("");
    const up = await setSampleFile(fs, s, { name: "pilot.mp3", copyTo: (d) => fs.writeBytes(d, new Uint8Array([1])) }, (p) => trash(fs, p));
    expect(up.fm.file).toBe("made-men-podcast.mp3");
    expect(up.fm.url).toBe(s.fm.url); // the link stays
    const re = await setSampleFile(fs, up, { name: "pilot.wav", copyTo: (d) => fs.writeBytes(d, new Uint8Array([2])) }, (p) => trash(fs, p));
    expect(re.fm.file).toBe("made-men-podcast.wav");
    expect(await fs.exists("samples/me/made-men-podcast.mp3")).toBe(false);
    expect((await fs.list(".manyapply/trash")).some((e) => e.path.endsWith("made-men-podcast.mp3"))).toBe(true);
  });
});

describe("documents", () => {
  it("guesses the type, tracks expiry and loads from the vault", async () => {
    const { createDocument, expiryState, guessDocType } = await import("../src/lib/documents");
    expect(guessDocType("W9 2026 signed.pdf")).toBe("W-9");
    expect(guessDocType("COI Lakeside.pdf")).toBe("Insurance certificate");
    expect(guessDocType("IRS determination letter.pdf")).toBe("501(c)(3) letter");
    const fs = new MemoryFS(sampleVault().files, false);
    const d = await createDocument(fs, "me", { title: "W9 2026", file: { name: "W9 2026.pdf", copyTo: (p) => fs.writeBytes(p, new Uint8Array([1])) } });
    expect(d.fm.type).toBe("W-9");
    expect(await fs.exists("documents/me/w9-2026.pdf")).toBe(true);
    const data = await loadVault(fs);
    expect(data.documents.some((x) => x.path === "me/w9-2026.md")).toBe(true);
    const states = Object.fromEntries(data.documents.map((x) => [x.path, expiryState(x)]));
    expect(states["me/w-9.md"]).toBe("soon");
    expect(states["lakeside-youth-theater/certificate-of-insurance.md"]).toBe("expired");
    expect(states["me/fiscal-sponsor-agreement.md"]).toBe("none");
  });

  it("is never included in Share client folder", async () => {
    const { zipClient } = await import("../src/lib/backup");
    const fs = new MemoryFS(sampleVault().files, false);
    const zip = await JSZip.loadAsync(await zipClient(fs, "lakeside-youth-theater", []));
    expect(Object.keys(zip.files).some((p) => p.startsWith("documents/"))).toBe(false);
  });
});

describe("feeds", () => {
  it("parses RSS with CDATA, entities and categories", async () => {
    const { parseFeed, matchesFilter, itemToGrant } = await import("../src/lib/feeds");
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>NYC Playwrights</title>
      <item><title>Call for Plays &amp; Monologues</title><link>https://example.org/a</link><guid isPermaLink="false">tag:1</guid>
      <pubDate>Mon, 02 Nov 2026 10:00:00 +0000</pubDate><category>Theater</category>
      <description><![CDATA[<p>Deadline: December 15, 2026. Prize of $1,000.</p><p>No fee.</p>]]></description></item>
      <item><title>Broadband</title><link>https://example.org/b</link><category><![CDATA[Infrastructure]]></category></item>
    </channel></rss>`;
    const { title, items } = parseFeed(xml, "x");
    expect(title).toBe("NYC Playwrights");
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: "tag:1", title: "Call for Plays & Monologues", link: "https://example.org/a", categories: ["Theater"] });
    expect(items[0].date).toBe("2026-11-02T10:00:00.000Z");
    expect(items[0].summary).toBe("Deadline: December 15, 2026. Prize of $1,000.\nNo fee.");
    expect(matchesFilter(items[0], "arts, theater")).toBe(true);
    expect(matchesFilter(items[1], "arts, theater")).toBe(false);
    expect(matchesFilter(items[1], "")).toBe(true);
    // "art" must not match "start"
    expect(matchesFilter({ ...items[1], title: "Start-up grants" }, "art")).toBe(false);
    const g = itemToGrant(items[0], "NYC Playwrights");
    expect(g.url).toBe("https://example.org/a");
    expect(g.max_award).toBe(1000);
    expect(g.eligibility).toContain("From NYC Playwrights.");
  });

  it("parses Atom and keeps the alternate link", async () => {
    const { parseFeed } = await import("../src/lib/feeds");
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">Blog</title>
      <entry><id>urn:1</id><title type="html">Residency &lt;b&gt;open&lt;/b&gt;</title>
      <link rel="replies" href="https://example.org/1#comments"/><link rel="alternate" type="text/html" href="https://example.org/1"/>
      <published>2026-10-01T00:00:00Z</published><summary>Four weeks.</summary></entry></feed>`;
    const { items } = parseFeed(xml, "b");
    expect(items[0]).toMatchObject({ id: "urn:1", title: "Residency open", link: "https://example.org/1", summary: "Four weeks." });
    expect(parseFeed("<html>not a feed</html>", "z").items).toEqual([]);
  });

  it("gives old settings the default feeds and keeps the user's choices", async () => {
    const { mergeFeeds, DEFAULT_FEEDS } = await import("../src/lib/feeds");
    expect(mergeFeeds(undefined).map((f) => f.id)).toEqual(DEFAULT_FEEDS.map((f) => f.id));
    const mine = mergeFeeds([{ id: "artdeadline", name: "AD", url: "https://x/feed", enabled: false, match: "" }, { id: "own", name: "Mine", url: "https://y/rss", enabled: true, match: "" }]);
    expect(mine.find((f) => f.id === "artdeadline")?.enabled).toBe(false);
    expect(mine.map((f) => f.id)).toEqual(["artdeadline", "own", "nycplaywrights"]);
  });

  it("drops the retired Grants.gov feed from saved settings", async () => {
    const { mergeFeeds } = await import("../src/lib/feeds");
    const saved = [{ id: "grants-gov", name: "Grants.gov", url: "https://www.grants.gov/rss/GG_NewOppByCategory.xml", enabled: true, match: "arts", builtin: true }];
    expect(mergeFeeds(saved).map((f) => f.id)).not.toContain("grants-gov");
  });
});

describe("displayText", () => {
  it("stops the app font drawing (c) as ©, without changing visible text", async () => {
    const { displayText } = await import("../src/lib/util");
    expect(displayText("501(c)(3) letter")).toBe("501(‌c)(3) letter");
    expect(displayText("501(c)(3) letter").replace(/‌/g, "")).toBe("501(c)(3) letter");
  });
});

describe("donor CSV import", () => {
  const csv = `First Name,Last Name,Email,Amount,Date,Payment Method,City,State
Jamie,Rivera,jamie@example.org,"$1,000.00",3/4/2026,check,Pittsburgh,PA
Jamie,Rivera,JAMIE@example.org,50,2026-06-01,card,,
Sam,Lee,,25,Feb 1 2026,PayPal,,
,,,10,2026-01-01,,,
Pat,Kim,pat@example.org,,,,,`;

  it("guesses columns, merges rows for the same person and logs gifts", async () => {
    const { autoDonorMapping, planDonorImport, donorDatesAmbiguous } = await import("../src/lib/donorImport");
    const { headers, rows } = readCsv(csv);
    const mapping = autoDonorMapping(headers);
    expect(mapping).toMatchObject({ "First Name": "first_name", Email: "email", Amount: "gift_amount", Date: "gift_date", City: "address", State: "address" });
    expect(donorDatesAmbiguous(rows, mapping)).toBe(true);
    const plan = planDonorImport([], rows, { mapping, dateOrder: "us" });
    expect(plan.created).toBe(3);
    expect(plan.gifts).toBe(3);
    expect(plan.giftTotal).toBe(1075);
    expect(plan.skippedRows).toBe(1);
    const jamie = plan.entries.find((e) => e.donor.fm.email === "jamie@example.org")!.donor;
    expect(jamie.fm.name).toBe("Jamie Rivera");
    expect(jamie.fm.address).toBe("Pittsburgh, PA");
    expect(jamie.fm.gifts.map((g) => g.date)).toEqual(["2026-06-01", "2026-03-04"]);
    expect(jamie.fm.stage).toBe("active");
    expect(plan.entries.find((e) => e.donor.fm.name === "Pat Kim")!.donor.fm.stage).toBe("prospect");
  });

  it("matches existing donors, keeps their details and skips gifts already logged", async () => {
    const { autoDonorMapping, planDonorImport, applyDonorImport, undoDonorImport } = await import("../src/lib/donorImport");
    const { createDonor, readDonor, writeDonor } = await import("../src/lib/donors");
    const fs = new MemoryFS();
    const slug = await createDonor(fs, "Jamie R.");
    const d = await readDonor(fs, `donors/${slug}.md`);
    d.fm.email = "jamie@example.org";
    d.fm.address = "1 Main St";
    d.fm.gifts = [{ date: "2026-03-04", amount: 1000, method: "check", note: "", acknowledged: true }];
    await writeDonor(fs, d);
    const before = await fs.readText(`donors/${slug}.md`);
    const { headers, rows } = readCsv(csv);
    const plan = planDonorImport([d], rows, { mapping: autoDonorMapping(headers), dateOrder: "us" });
    expect(plan.updated).toBe(1);
    expect(plan.created).toBe(2);
    expect(plan.duplicateGifts).toBe(1);
    const r = await applyDonorImport(fs, plan);
    const after = await readDonor(fs, `donors/${slug}.md`);
    expect(after.fm.name).toBe("Jamie R.");
    expect(after.fm.address).toBe("1 Main St");
    expect(after.fm.gifts).toHaveLength(2);
    await undoDonorImport(fs, r);
    expect(await fs.readText(`donors/${slug}.md`)).toBe(before);
    expect(await fs.exists("donors/sam-lee.md")).toBe(false);
  });
});

describe("moveDocument", () => {
  it("moves a document and its file to another client's folder", async () => {
    const { createDocument, moveDocument, documentFilePath } = await import("../src/lib/documents");
    const fs = new MemoryFS();
    const d = await createDocument(fs, "me", { title: "W-9 2026", file: { name: "w9.pdf", copyTo: (p) => fs.writeBytes(p, new Uint8Array([1])) } });
    await createDocument(fs, "lakeside", { title: "W-9 2026" });
    const moved = await moveDocument(fs, d, "lakeside");
    expect(moved.path).toBe("lakeside/w-9-2026-2.md");
    expect(moved.fm.file).toBe("w-9-2026-2.pdf");
    expect(await fs.exists(documentFilePath(moved))).toBe(true);
    expect(await fs.exists("documents/me/w-9-2026.md")).toBe(false);
    expect(await fs.exists("documents/me/w-9-2026.pdf")).toBe(false);
  });
});

describe("moving Library items keeps applications linked", () => {
  it("updates library_items, work_samples and documents on grants", async () => {
    const { createLibraryItem, moveLibraryItem, loadVault } = await import("../src/lib/vault");
    const { createSample, moveSample } = await import("../src/lib/samples");
    const { createDocument, moveDocument } = await import("../src/lib/documents");
    const fs = new MemoryFS();
    await fs.writeText("clients/me.md", "---\nname: Me\n---\n");
    const item = await createLibraryItem(fs, "me", "Bio");
    const sample = await createSample(fs, "me", { title: "Clip", file: { name: "clip.mp4", copyTo: (p) => fs.writeBytes(p, new Uint8Array([1])) } });
    const doc = await createDocument(fs, "me", { title: "W-9" });
    const g = await createGrant(fs, { title: "X", funder: "f", deadline: "2027-01-01", library_items: [item.path], work_samples: [sample.path], documents: [doc.path] } as never);
    const newItem = await moveLibraryItem(fs, item.path, "shared");
    const newSample = await moveSample(fs, sample, "shared");
    const newDoc = await moveDocument(fs, doc, "lakeside");
    const data = await loadVault(fs);
    const after = data.grants.find((x) => x.folder === g.folder)!;
    expect(after.fm.library_items).toEqual([newItem]);
    expect(after.fm.work_samples).toEqual([newSample.path]);
    expect(after.fm.documents).toEqual([newDoc.path]);
    expect(await fs.exists("samples/shared/clip.mp4")).toBe(true);
  });
});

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

describe("new reports", () => {
  it("year in review counts what was sent, decided and given that year", async () => {
    const { yearReview, yearReviewText } = await import("../src/lib/reportStats");
    const { normalizeDonor } = await import("../src/lib/donors");
    const g = (raw: Record<string, unknown>) => ({ folder: String(raw.title), fm: normalizeGrantForTest(raw), body: "", lastEdited: 0 }) as never;
    const grants = [
      g({ title: "A", funder: "old", status: "awarded", submitted_on: "2025-02-01", decision_on: "2025-05-01", amount_requested: 5000, amount_awarded: 4000 }),
      g({ title: "B", funder: "old", status: "declined", submitted_on: "2024-02-01", decision_on: "2024-05-01" }),
      g({ title: "C", funder: "new", status: "submitted", submitted_on: "2025-09-01", amount_requested: 1000 }),
      g({ title: "D", funder: "x", status: "researching", deadline: "2025-10-01" }),
    ];
    const donors = [normalizeDonor("pat", { name: "Pat", gifts: [{ date: "2025-03-01", amount: 100 }, { date: "2024-03-01", amount: 50 }] }, "")];
    const r = yearReview(grants, donors, 2025);
    expect(r).toMatchObject({ submitted: 2, requested: 6000, awarded: 1, awardedTotal: 4000, declined: 0, winRate: 1, pending: 1, newFunders: ["new"] });
    expect(r.gifts).toEqual({ count: 1, total: 100, donors: 1 });
    expect(yearReviewText(r, "Me", (s) => s.toUpperCase())).toContain("Top funders: OLD ($4,000)");
  });

  it("document readiness picks the best document per column", async () => {
    const { documentReadiness } = await import("../src/lib/reportStats");
    const { normalizeDocument } = await import("../src/lib/documents");
    const docs = [
      normalizeDocument({ title: "W-9", type: "W-9", expires: "2026-01-01" }, "me/w9-old.md", ""),
      normalizeDocument({ title: "W-9 new", type: "W-9", expires: "2027-12-01" }, "me/w9.md", ""),
      normalizeDocument({ title: "COI", type: "Insurance certificate", expires: "2026-12-01" }, "me/coi.md", ""),
      normalizeDocument({ title: "FS", type: "Fiscal sponsor agreement" }, "lake/fs.md", ""),
    ];
    const clients = [{ slug: "me", fm: { name: "Me" } }, { slug: "lake", fm: { name: "Lake" } }] as never;
    const [me, lake] = documentReadiness(clients, docs, new Date("2026-11-22"));
    expect(me.cells.map((c) => c.state)).toEqual(["ok", "missing", "soon", "missing", "missing", "missing"]);
    expect(me.cells[0].doc?.path).toBe("me/w9.md");
    expect(lake.cells[1].state).toBe("ok");
    expect(lake.ready).toBe(1);
  });

  it("giving report works out new, returning and retained donors", async () => {
    const { givingReport } = await import("../src/lib/reportStats");
    const { normalizeDonor } = await import("../src/lib/donors");
    const donors = [
      normalizeDonor("a", { name: "A", gifts: [{ date: "2025-01-01", amount: 100, method: "check" }, { date: "2026-02-01", amount: 300, method: "card", acknowledged: true }] }, ""),
      normalizeDonor("b", { name: "B", gifts: [{ date: "2025-06-01", amount: 50 }] }, ""),
      normalizeDonor("c", { name: "C", gifts: [{ date: "2026-03-01", amount: 25, method: "card" }] }, ""),
    ];
    const r = givingReport(donors, 2026, "2026-11-22");
    expect(r).toMatchObject({ total: 325, donors: 2, newDonors: 1, returningDonors: 1, retention: 0.5, largestGift: 300 });
    expect(r.topDonors[0]).toMatchObject({ name: "A", total: 300 });
    expect(r.byMethod).toEqual([{ method: "card", total: 325, count: 2 }]);
    expect(r.byYear.map((y) => y.total)).toEqual([0, 0, 0, 150, 325]);
    expect(r.unthanked.count).toBe(3);
  });
});

describe("donors by client", () => {
  it("keeps who a donor gives to (several allowed), reads 0.5.0 files, and splits gifts by client", async () => {
    const { normalizeDonor, donorsFor, giftsFor, summarize, writeDonor, readDonor } = await import("../src/lib/donors");
    const a = normalizeDonor("a", { name: "A" }, "");
    const legacy = normalizeDonor("b", { name: "B", client: "lakeside" }, "");
    const both = normalizeDonor("c", {
      name: "C",
      gave_to: ["me", "lakeside"],
      gifts: [{ date: "2026-02-01", amount: 100 }, { date: "2026-03-01", amount: 40, to: "lakeside" }],
    }, "");
    expect(a.fm.gave_to).toEqual(["me"]);
    expect(legacy.fm.gave_to).toEqual(["lakeside"]);
    expect("client" in legacy.fm).toBe(false);
    expect(donorsFor([a, legacy, both], "lakeside").map((d) => d.slug)).toEqual(["b", "c"]);
    expect(donorsFor([a, legacy, both], "me").map((d) => d.slug)).toEqual(["a", "c"]);
    expect(giftsFor(both, "lakeside").map((g) => g.amount)).toEqual([40]);
    expect(summarize(both, 2026, "me").lifetime).toBe(100);
    expect(summarize(both, 2026).lifetime).toBe(140);
    // A gift's "to" is written only when it differs from the first "gave to".
    const fs = new MemoryFS();
    await writeDonor(fs, both);
    const text = await fs.readText("donors/c.md");
    expect(text).toContain("gave_to: [me, lakeside]");
    expect(text.match(/to: lakeside/g)).toHaveLength(1);
    expect((await readDonor(fs, "donors/c.md")).fm.gifts.map((g) => g.to)).toEqual(["lakeside", ""]);
  });

  it("imports to a client, merges with the same person, and adds the client to who they give to", async () => {
    const { autoDonorMapping, planDonorImport } = await import("../src/lib/donorImport");
    const { normalizeDonor, giftTo } = await import("../src/lib/donors");
    const mine = normalizeDonor("jamie-rivera", { name: "Jamie Rivera", email: "jamie@example.org" }, "");
    const { headers, rows } = readCsv(`Name,Email,Amount,Date,Gave to\nJamie Rivera,jamie@example.org,50,2026-06-01,\nSam Lee,sam@example.org,20,2026-06-02,Me; Lakeside Youth Theater\nPat Kim,pat@example.org,10,2026-06-03,Unknown Org\n`);
    const mapping = autoDonorMapping(headers);
    expect(mapping["Gave to"]).toBe("client");
    const clients = [{ slug: "me", name: "Me" }, { slug: "lakeside", name: "Lakeside Youth Theater" }];
    const plan = planDonorImport([mine], rows, { mapping, dateOrder: "us", client: "lakeside", clients });
    const by = (name: string) => plan.entries.find((e) => e.donor.fm.name === name)!;
    // Jamie is the same person: one file, now giving to both, and this gift counts for Lakeside.
    expect(by("Jamie Rivera").isNew).toBe(false);
    expect(by("Jamie Rivera").donor.fm.gave_to).toEqual(["me", "lakeside"]);
    const jamie = by("Jamie Rivera").donor;
    expect(giftTo(jamie, jamie.fm.gifts[0])).toBe("lakeside");
    // A "Gave to" cell can name several clients; an unknown name falls back to the chosen client.
    expect(by("Sam Lee").donor.fm.gave_to).toEqual(["me", "lakeside"]);
    expect(by("Pat Kim").donor.fm.gave_to).toEqual(["lakeside"]);
  });

  it("keeps a history of donor imports that can be undone later", async () => {
    const { autoDonorMapping, planDonorImport, applyDonorImport, saveDonorImportLog, listDonorImports, undoDonorImportLog } = await import("../src/lib/donorImport");
    const { createDonor, readDonor } = await import("../src/lib/donors");
    const fs = new MemoryFS();
    const slug = await createDonor(fs, "Ruth Okafor");
    const before = await fs.readText(`donors/${slug}.md`);
    const { headers, rows } = readCsv(`Name,Amount,Date\nRuth Okafor,25,2026-06-01\nNew Person,10,2026-06-02\n`);
    const existing = [await readDonor(fs, `donors/${slug}.md`)];
    const plan = planDonorImport(existing, rows, { mapping: autoDonorMapping(headers), dateOrder: "us" });
    const log = await saveDonorImportLog(fs, await applyDonorImport(fs, plan), { file: "paypal.csv", client: "me", plan });
    const logs = await listDonorImports(fs);
    expect(logs.map((l) => [l.file, l.createdCount, l.updatedCount, l.gifts, l.undone])).toEqual([["paypal.csv", 1, 1, 2, false]]);
    await undoDonorImportLog(fs, log);
    expect(await fs.readText(`donors/${slug}.md`)).toBe(before);
    expect(await fs.exists("donors/new-person.md")).toBe(false);
    expect((await listDonorImports(fs))[0].undone).toBe(true);
  });
});

describe("donor export", () => {
  it("exports donors and gifts that the import reads back without duplicates", async () => {
    const { donorsCsv, giftsCsv } = await import("../src/lib/donorExport");
    const { autoDonorMapping, planDonorImport } = await import("../src/lib/donorImport");
    const { normalizeDonor, donorsFor } = await import("../src/lib/donors");
    const donors = [
      normalizeDonor("ruth", { name: "Ruth Okafor", email: "ruth@example.org", stage: "major", gifts: [{ date: "2026-10-01", amount: 2500, method: "Check", note: "Made Men, development", acknowledged: false }, { date: "2025-11-08", amount: 1500, method: "Check", acknowledged: true }] }, "Loves new plays.\n"),
      normalizeDonor("priya", { name: "Priya Raman", gave_to: ["lake"], stage: "prospect" }, ""),
    ];
    const name = (s: string) => (s === "lake" ? "Lakeside Youth Theater" : "Me");
    const clients = [{ slug: "me", name: "Me" }, { slug: "lake", name: "Lakeside Youth Theater" }];

    const gifts = readCsv(giftsCsv(donors, name));
    expect(gifts.headers).toEqual(["Date", "Name", "Email", "Gave to", "Amount", "Method", "Gift note", "Thanked"]);
    expect(gifts.rows[0]).toMatchObject({ Date: "2026-10-01", Name: "Ruth Okafor", Amount: "2500", "Gift note": "Made Men, development", Thanked: "no" });
    // Importing the gifts back over the same donors adds nothing.
    const back = planDonorImport(donors, gifts.rows, { mapping: autoDonorMapping(gifts.headers), dateOrder: "us", clients });
    expect(back.gifts).toBe(0);
    expect(back.duplicateGifts).toBe(2);
    // Into an empty vault, gifts come back with their thanked state.
    const fresh = planDonorImport([], gifts.rows, { mapping: autoDonorMapping(gifts.headers), dateOrder: "us", clients });
    expect(fresh.entries[0].donor.fm.gifts.map((g) => g.acknowledged)).toEqual([false, true]);

    const people = readCsv(donorsCsv(donorsFor(donors, "lake"), name, 2026));
    expect(people.rows).toHaveLength(1);
    expect(people.rows[0]).toMatchObject({ Name: "Priya Raman", "Gave to": "Lakeside Youth Theater", Stage: "prospect" });
    const plan = planDonorImport([], people.rows, { mapping: autoDonorMapping(people.headers), dateOrder: "us", clients });
    expect(plan.entries[0].donor.fm).toMatchObject({ name: "Priya Raman", gave_to: ["lake"], stage: "prospect" });
  });
});

describe("no reporting needed", () => {
  it("stops asking for reporting dates once it's checked", () => {
    const g = (raw: Record<string, unknown>) => ({ folder: "x", fm: normalizeGrantForTest({ title: "A", funder: "f", status: "awarded", ...raw }), body: "", lastEdited: 0 }) as never;
    const asks = (x: never) => needsAttention([x], new Date("2026-11-23")).some((a) => a.kind === "noreports");
    expect(asks(g({}))).toBe(true);
    expect(asks(g({ no_reporting: true }))).toBe(false);
    expect(normalizeGrantForTest({ title: "A", no_reporting: "true" }).no_reporting).toBe(true);
    expect(normalizeGrantForTest({ title: "A" }).no_reporting).toBe(false);
  });
});

describe("CSV exports can't carry live spreadsheet formulas", () => {
  it("neutralizes formula-like text and reads it back unchanged", async () => {
    const { csvSafe } = await import("../src/lib/csvImport");
    expect(csvSafe('=HYPERLINK("http://evil.example","x")')).toBe(`'=HYPERLINK("http://evil.example","x")`);
    expect(csvSafe("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvSafe("-250")).toBe("-250");
    expect(csvSafe(1500)).toBe("1500");
    expect(csvSafe("Project Grant")).toBe("Project Grant");
    const g = { folder: "x", fm: normalizeGrantForTest({ title: "=cmd|' /C calc'!A0", funder: "f" }), body: "", lastEdited: 0 } as never;
    const { exportGrantsCsv } = await import("../src/lib/csvImport");
    const csv = exportGrantsCsv([g], (s) => s, (s) => s);
    expect(csv).toContain("'=cmd");
    expect(readCsv(csv).rows[0].title).toBe("=cmd|' /C calc'!A0");
    const lines = parseBudgetCsv(stringifyBudgetCsv([{ id: "1", category: "Fees", type: "Expense", line_item: "+1 (412) 555-0100 line", quantity: null, rate: null, amount: -50, notes: "@note" } as never]));
    expect(lines[0]).toMatchObject({ line_item: "+1 (412) 555-0100 line", notes: "@note", amount: -50 });
  });
});

describe("Library budget names", () => {
  it("keeps capitals in the file name and reads names back", async () => {
    const { libraryBudgetFile, libraryBudgetName } = await import("../src/lib/budget");
    expect(libraryBudgetFile("Made Men staged reading")).toBe("Made-Men-staged-reading.csv");
    expect(libraryBudgetFile("  ../a/b: c?  ")).toBe("ab-c.csv");
    expect(libraryBudgetFile("")).toBe("budget.csv");
    expect(libraryBudgetName("Made-Men-staged-reading.csv")).toBe("Made Men staged reading");
    expect(libraryBudgetName("staged-reading.csv")).toBe("Staged reading");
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

describe("feed items drop off when stale", () => {
  it("drops old items and ones whose dates have all passed", async () => {
    const { isStaleFeedItem } = await import("../src/lib/feeds");
    const today = new Date("2026-11-23T12:00:00Z");
    const item = (date: string, summary: string) => ({ id: "x", feedId: "f", title: "Call", link: "", date, summary, categories: [] });
    expect(isStaleFeedItem(item("2026-11-20T00:00:00Z", "Deadline January 15, 2027."), today)).toBe(false);
    expect(isStaleFeedItem(item("2026-11-20T00:00:00Z", "Rolling, no deadline."), today)).toBe(false);
    expect(isStaleFeedItem(item("2026-08-01T00:00:00Z", "Deadline January 15, 2027."), today)).toBe(true); // over 60 days old
    expect(isStaleFeedItem(item("2026-11-01T00:00:00Z", "Applications were due November 10, 2026."), today)).toBe(true); // deadline passed
    expect(isStaleFeedItem(item("", "No date at all."), today)).toBe(false);
  });
});
