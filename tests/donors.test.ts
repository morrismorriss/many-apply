import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { readCsv } from "../src/lib/csvImport";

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
