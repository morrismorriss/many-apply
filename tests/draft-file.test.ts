import { describe, expect, it } from "vitest";
import { DraftFile } from "../src/lib/draftFile";
import { MemoryFS } from "../src/lib/fs/memory";
import { todayISO } from "../src/lib/util";

const path = "grants/a/drafts/01-story.md";
const copy = `grants/a/drafts/01-story-other-version-${todayISO()}`;

async function open(text = "first") {
  const fs = new MemoryFS();
  await fs.writeText(path, text);
  const file = new DraftFile(fs, path);
  expect(await file.load()).toBe(text);
  return { fs, file };
}

describe("drafts that change outside the app", () => {
  it("doesn't touch the file when nothing was typed", async () => {
    const { fs, file } = await open();
    await fs.writeText(path, "edited in Obsidian");
    expect(await file.save()).toBeNull();
    expect(await fs.readText(path)).toBe("edited in Obsidian");
  });

  it("doesn't put old text back after an earlier save", async () => {
    const { fs, file } = await open();
    file.edit("typed here");
    await file.save();
    await fs.writeText(path, "edited in Obsidian");
    await file.save();
    expect(await fs.readText(path)).toBe("edited in Obsidian");
  });

  it("keeps both versions when both changed, every time", async () => {
    const { fs, file } = await open();
    await fs.writeText(path, "outside 1");
    file.edit("typed 1");
    expect(await file.save()).toBe(`${copy}.md`);
    await fs.writeText(path, "outside 2");
    file.edit("typed 2");
    expect(await file.save()).toBe(`${copy}-2.md`);
    expect(await fs.readText(path)).toBe("typed 2");
    expect(await fs.readText(`${copy}.md`)).toBe("outside 1");
    expect(await fs.readText(`${copy}-2.md`)).toBe("outside 2");
  });

  it("picks up outside changes only when there's no unsaved typing", async () => {
    const { fs, file } = await open();
    await fs.writeText(path, "outside");
    expect(await file.load()).toBe("outside");
    file.edit("typed");
    expect(await file.load()).toBeNull();
  });

  it("never writes over a file it can't read", async () => {
    const { fs, file } = await open();
    const read = fs.readText.bind(fs);
    fs.readText = () => Promise.reject(new Error("not downloaded yet"));
    await expect(new DraftFile(fs, path).load()).rejects.toThrow("not downloaded");
    file.edit("typed");
    await expect(file.save()).rejects.toThrow("not downloaded");
    fs.readText = read;
    expect(await fs.readText(path)).toBe("first");
    await file.save();
    expect(await fs.readText(path)).toBe("typed");
  });
});

describe("ordinary draft saving", () => {
  it("makes the file for a new draft", async () => {
    const fs = new MemoryFS();
    const file = new DraftFile(fs, path);
    expect(await file.load()).toBe("");
    file.edit("hello");
    expect(await file.save()).toBeNull();
    expect(await fs.readText(path)).toBe("hello");
  });

  it("doesn't mistake its own saves for outside changes, and saves clearing the text", async () => {
    const { fs, file } = await open();
    file.edit("one");
    const a = file.save();
    file.edit("");
    expect(await Promise.all([a, file.save()])).toEqual([null, null]);
    expect(await fs.readText(path)).toBe("");
  });
});
