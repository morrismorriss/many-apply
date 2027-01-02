import { describe, expect, it } from "vitest";
import { parseFrontmatter, stringifyFrontmatter } from "../src/lib/frontmatter";
import { findAmounts, findDates, parseDate } from "../src/lib/extract";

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

describe("displayText", () => {
  it("stops the app font drawing (c) as ©, without changing visible text", async () => {
    const { displayText } = await import("../src/lib/util");
    expect(displayText("501(c)(3) letter")).toBe("501(‌c)(3) letter");
    expect(displayText("501(c)(3) letter").replace(/‌/g, "")).toBe("501(c)(3) letter");
  });
});
