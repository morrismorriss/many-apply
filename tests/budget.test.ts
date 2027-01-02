import { describe, expect, it } from "vitest";
import { budgetTotals, parseBudgetCsv, stringifyBudgetCsv } from "../src/lib/budget";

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
