import { describe, expect, it } from "vitest";
import { MemoryFS } from "../src/lib/fs/memory";
import { loadVault, saveGrant } from "../src/lib/vault";
import { sampleVault } from "../src/lib/sample";
import {
  createSample,
  duplicateSample,
  kindForFile,
  kindForUrl,
  normalizeSample,
  sampleCaption,
  samplesForClient,
} from "../src/lib/samples";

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
