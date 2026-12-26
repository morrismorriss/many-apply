// Annual opportunities: the applications to one program, grouped across years.
import { DONE_STATUSES, type Grant } from "./model";
import { daysBetween, fromISO, slugify, toISO } from "./util";

/** Drop 4-digit years so "Project Grant 2027" and "Project Grant 2028" share a series key. */
export function stripYears(title: string): string {
  return title.replace(/\b(19|20)\d{2}\b/g, " ").replace(/\s+/g, " ").trim();
}

export function derivedSeriesKey(client: string, funder: string, title: string): string {
  const base = `${client} ${funder} ${stripYears(title)}`.trim();
  return base ? slugify(base, 60) : "opportunity";
}

/** The stable key for an application's opportunity: explicit, else derived from client, funder and title. */
export function seriesKey(g: Grant): string {
  return g.fm.series || derivedSeriesKey(g.fm.client, g.fm.funder, g.fm.title);
}

export function isAnnual(g: Grant): boolean {
  return g.fm.recurrence === "annual";
}

function cycleDate(g: Grant): string {
  return g.fm.deadline || g.fm.created || "";
}

export function cycleYear(g: Grant): number | null {
  return fromISO(cycleDate(g))?.getFullYear() ?? null;
}

/** Applications in the same opportunity, oldest first. */
export function seriesMembers(grants: Grant[], key: string): Grant[] {
  return grants.filter((g) => seriesKey(g) === key).sort((a, b) => cycleDate(a).localeCompare(cycleDate(b)));
}

function leapSafe(year: number, month: number, day: number): string {
  const last = new Date(year, month + 1, 0).getDate();
  return toISO(new Date(year, month, Math.min(day, last)));
}

/** Advance a date by whole years, clamping 29 February to 28 February. */
export function addYears(iso: string, years: number): string | null {
  const d = fromISO(iso);
  if (!d) return null;
  return leapSafe(d.getFullYear() + years, d.getMonth(), d.getDate());
}

/** The deadline one annual cycle after `deadline`, or later if whole years were missed. */
export function nextCycleDeadline(deadline: string | null | undefined, today = new Date()): string | null {
  const d = fromISO(deadline);
  if (!d) return null;
  const todayIso = toISO(today);
  let year = d.getFullYear() + 1;
  for (let i = 0; i < 100; i++, year++) {
    const candidate = leapSafe(year, d.getMonth(), d.getDate());
    if (candidate > todayIso) return candidate;
  }
  return null;
}

/** Keep a year in the title in step with the new cycle, when it has one. */
export function nextCycleTitle(title: string, year: number | undefined): string {
  if (!year || !/\b(19|20)\d{2}\b/.test(title)) return title;
  return title.replace(/\b(19|20)\d{2}\b/g, String(year));
}

export interface Renewal {
  key: string;
  latest: Grant;
  nextDeadline: string;
  days: number;
  members: Grant[];
}

/** The projected next cycle for one opportunity, or null when it shouldn't be projected yet. */
export function renewalFor(members: Grant[], today = new Date()): Renewal | null {
  if (!members.some(isAnnual)) return null;
  const sorted = [...members].sort((a, b) => cycleDate(a).localeCompare(cycleDate(b)));
  const latest = sorted[sorted.length - 1];
  if (!latest?.fm.deadline || !DONE_STATUSES.includes(latest.fm.status)) return null;
  const nextDeadline = nextCycleDeadline(latest.fm.deadline, today);
  if (!nextDeadline) return null;
  const projectedYear = fromISO(nextDeadline)?.getFullYear();
  if (projectedYear && sorted.some((g) => cycleYear(g) === projectedYear)) return null;
  const target = fromISO(nextDeadline);
  if (!target) return null;
  return { key: seriesKey(latest), latest, nextDeadline, days: daysBetween(today, target), members: sorted };
}

/** Every annual opportunity whose next cycle is projected. Soonest first. */
export function renewals(grants: Grant[], today = new Date()): Renewal[] {
  const groups = new Map<string, Grant[]>();
  for (const g of grants) {
    const key = seriesKey(g);
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  const out: Renewal[] = [];
  for (const members of groups.values()) {
    const r = renewalFor(members, today);
    if (r) out.push(r);
  }
  return out.sort((a, b) => a.days - b.days);
}
