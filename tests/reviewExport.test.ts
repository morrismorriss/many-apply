import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { normalizeSample } from "../src/lib/samples";
import { buildReviewDocx, draftParagraphs, reviewDocumentXml } from "../src/lib/reviewExport";
import { normalizeGrantForTest } from "./helpers";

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
