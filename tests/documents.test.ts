import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { createGrant, loadVault } from "../src/lib/vault";
import { sampleVault } from "../src/lib/sample";
import JSZip from "jszip";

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
