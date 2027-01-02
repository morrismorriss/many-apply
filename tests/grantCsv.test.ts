import { describe, expect, it } from "vitest";
import { parseBudgetCsv, stringifyBudgetCsv } from "../src/lib/budget";
import { MemoryFS } from "../src/lib/fs/memory";
import { loadVault } from "../src/lib/vault";
import { autoMapping, buildPreview, readCsv, runImport, undoImport, guessStatus } from "../src/lib/csvImport";
import { normalizeGrantForTest } from "./helpers";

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
