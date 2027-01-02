import { safeDraftPath } from "../fs/types";
import { type Question } from "../model";

const Q_HEAD = /^###\s+(?:(\d+)[.)]\s*)?(.+?)\s*$/;

const LIMIT = /\((\d[\d,]*)\s*(words?|characters?|chars?)\)\s*$/i;

export function parseQuestions(body: string): Question[] {
  const lines = body.split(/\r?\n/);
  const out: Question[] = [];
  let inQ = false;
  let cur: Question | null = null;
  for (const line of lines) {
    if (/^##\s+/.test(line) && !/^###/.test(line)) {
      inQ = /^##\s+questions\b/i.test(line);
      cur = null;
      continue;
    }
    if (!inQ) continue;
    const h = Q_HEAD.exec(line);
    if (h) {
      let title = h[2];
      let limit: number | null = null;
      let limitUnit: Question["limitUnit"] = "words";
      const lm = LIMIT.exec(title);
      if (lm) {
        limit = parseInt(lm[1].replace(/,/g, ""), 10);
        limitUnit = /^char/i.test(lm[2]) ? "characters" : "words";
        title = title.slice(0, lm.index).trim();
      }
      cur = { number: h[1] ?? String(out.length + 1), title, limit, limitUnit, draft: null };
      out.push(cur);
      continue;
    }
    const d = /^\s*Draft:\s*(\S.*?)\s*$/i.exec(line);
    if (d && cur) cur.draft = safeDraftPath(d[1].replace(/^\[.*?\]\((.*)\)$/, "$1")) || null;
  }
  return out;
}

/** Add a question to the body's "## Questions" section (creating it if needed). */
export function addQuestionToBody(body: string, q: { title: string; limit: number | null; unit: string; draft: string }): string {
  const head = `### ${q.title.match(/^\d+\./) ? "" : ""}${q.title}${q.limit ? ` (${q.limit} ${q.unit})` : ""}`;
  const block = `${head}\nDraft: ${q.draft}\n`;
  const lines = body.split("\n");
  const qi = lines.findIndex((l) => /^##\s+questions\b/i.test(l));
  if (qi < 0) {
    const ni = lines.findIndex((l) => /^##\s+notes\b/i.test(l));
    const section = `## Questions\n${block}`;
    if (ni < 0) return body.trimEnd() + `\n\n${section}`;
    lines.splice(ni, 0, section);
    return lines.join("\n");
  }
  let end = lines.length;
  for (let i = qi + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i]) && !/^###/.test(lines[i])) {
      end = i;
      break;
    }
  }
  while (end > qi + 1 && lines[end - 1].trim() === "") end--;
  lines.splice(end, 0, "", block.trimEnd());
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

export function defaultGrantBody(): string {
  return `## Eligibility\n\n\n## Questions\n\n\n## Notes\n\n`;
}

/** Text of a "## Heading" section in the body. */
export function bodySection(body: string, heading: string): string {
  const re = new RegExp(`^##\\s+${heading}\\s*$`, "im");
  const m = re.exec(body);
  if (!m) return "";
  const rest = body.slice(m.index + m[0].length);
  const next = /^##\s+(?!#)/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

export function setBodySection(body: string, heading: string, text: string): string {
  const re = new RegExp(`^##\\s+${heading}\\s*$`, "im");
  const m = re.exec(body);
  if (!m) return body.trimEnd() + `\n\n## ${heading}\n${text.trim()}\n`;
  const start = m.index + m[0].length;
  const rest = body.slice(start);
  const next = /^##\s+(?!#)/m.exec(rest);
  const end = next ? start + next.index : body.length;
  return body.slice(0, start) + `\n${text.trim()}\n${next ? "\n" : ""}` + body.slice(end);
}
