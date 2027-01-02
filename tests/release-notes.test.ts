import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { changelogSection, releaseNotes } from "../scripts/release-notes.mjs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const sample = "# Changelog\n\n## [Unreleased]\n\n## [0.10.1] - 2026-02-02\n\n### Fixed\n\n- B\n\n## [0.10.0] - 2026-01-01\n\n- A\n";

describe("release notes", () => {
  it("picks only the section for the tag", () => {
    expect(changelogSection(sample, "v0.10.1")).toBe("### Fixed\n\n- B");
    expect(changelogSection(sample, "v0.10.0")).toBe("- A");
  });

  it("refuses a version that is missing, empty or only a partial match", () => {
    expect(() => changelogSection(sample, "v0.10")).toThrow(/no "## \[0\.10\]"/);
    expect(() => changelogSection(sample, "v9.9.9")).toThrow(/no "## \[9\.9\.9\]"/);
    expect(() => changelogSection(sample, "Unreleased")).toThrow(/empty/);
  });

  it("puts the install notes under this version's changes", () => {
    const install = read(".github/release-install-notes.md");
    const changelog = read("CHANGELOG.md");
    const notes = releaseNotes(changelog, install, pkg.version);
    expect(notes.startsWith(changelogSection(changelog, pkg.version))).toBe(true);
    expect(notes.endsWith(`---\n\n${install.trim()}\n`)).toBe(true);
  });
});
