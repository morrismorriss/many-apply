// Prints a GitHub Release's notes: that version's section of CHANGELOG.md, then the install notes.
// Usage: node scripts/release-notes.mjs v0.10.2   (or "Unreleased" to preview what's coming)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The text under "## <version>", without the heading. Throws if the section is missing or empty. */
export function changelogSection(changelog, version) {
  const wanted = version.replace(/^v/, "");
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith("## ") && l.slice(3).trim().split(/\s+/)[0] === wanted);
  if (start < 0) throw new Error(`CHANGELOG.md has no "## ${wanted}" section. Add one before releasing.`);
  const length = lines.slice(start + 1).findIndex((l) => l.startsWith("## "));
  const body = lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join("\n").trim();
  if (!body) throw new Error(`The "## ${wanted}" section of CHANGELOG.md is empty.`);
  return body;
}

export function releaseNotes(changelog, installNotes, version) {
  return `${changelogSection(changelog, version)}\n\n---\n\n${installNotes.trim()}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  try {
    process.stdout.write(releaseNotes(read("CHANGELOG.md"), read(".github/release-install-notes.md"), process.argv[2] ?? ""));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
