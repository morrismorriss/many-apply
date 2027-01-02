import {
  DEADLINE_TYPES,
  GRANT_TYPES,
  ME,
  RECURRENCES,
  STATUSES,
  clientsOf,
  type GrantFM,
  type Recurrence,
  type ReportDate,
  type Status,
  type StatusEvent,
} from "../model";
import { asArray, fromISO, parseNumber, slugify, str, toISO, todayISO } from "../util";

export const GRANT_ORDER = [
  "title", "client", "clients", "funder", "url", "type", "series", "recurrence", "status", "starred",
  "amount_requested", "amount_awarded", "max_award", "currency", "deadline", "deadline_type", "project",
  "location", "tags", "submitted_on", "decision_expected", "decision_on", "todoist_task_ids", "reports",
  "no_reporting", "work_samples", "library_items", "documents", "created", "updated", "status_history", "time_log",
];

function dateStr(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return str(v).trim();
}

/** Keep a real ISO date; drop anything the app can't safely render or put in a calendar. */
function isoDate(v: unknown): string {
  const s = dateStr(v);
  const d = fromISO(s);
  return d && toISO(d) === s.slice(0, 10) ? toISO(d) : "";
}

export function normalizeGrant(raw: Record<string, unknown>, folder: string): GrantFM {
  const status = STATUSES.includes(raw.status as Status) ? (raw.status as Status) : "researching";
  const type = GRANT_TYPES.includes(raw.type as never) ? (raw.type as GrantFM["type"]) : "grant";
  const dtype = DEADLINE_TYPES.includes(String(raw.deadline_type).toLowerCase() as never)
    ? (String(raw.deadline_type).toLowerCase() as GrantFM["deadline_type"])
    : "fixed";
  const recurrence: Recurrence = RECURRENCES.includes(raw.recurrence as Recurrence) ? (raw.recurrence as Recurrence) : "none";
  const reports: ReportDate[] = Array.isArray(raw.reports)
    ? (raw.reports as Record<string, unknown>[])
        .filter((r) => r && typeof r === "object")
        .map((r) => ({
          title: str(r.title) || "Report",
          due: isoDate(r.due),
          submitted_on: isoDate(r.submitted_on) || null,
          todoist_task_id: str(r.todoist_task_id) || null,
          notes: str(r.notes) || null,
        }))
    : [];
  const history: StatusEvent[] = Array.isArray(raw.status_history)
    ? (raw.status_history as Record<string, unknown>[])
        .filter((h) => h && STATUSES.includes(h.status as Status))
        .map((h) => ({ status: h.status as Status, date: isoDate(h.date) }))
        .filter((h) => h.date)
    : [];
  const created = isoDate(raw.created) || todayISO();
  // The main client comes first; "clients" lists anyone else it's for (older files only have "client").
  const listed = asArray(raw.clients).map(slugOrMe);
  const main = str(raw.client).trim() ? slugOrMe(raw.client) : listed[0] ?? ME;
  const clients = [...new Set([main, ...listed])];
  const fm: GrantFM = {
    ...raw,
    title: str(raw.title) || folder,
    client: main,
    clients,
    funder: str(raw.funder),
    url: str(raw.url),
    type,
    series: str(raw.series).trim(),
    recurrence,
    status,
    starred: raw.starred === true || raw.starred === "true",
    amount_requested: parseNumber(raw.amount_requested),
    amount_awarded: parseNumber(raw.amount_awarded),
    max_award: parseNumber(raw.max_award),
    currency: str(raw.currency) || "USD",
    deadline: isoDate(raw.deadline),
    deadline_type: dtype,
    project: str(raw.project),
    location: str(raw.location),
    tags: asArray(raw.tags),
    submitted_on: isoDate(raw.submitted_on),
    decision_expected: isoDate(raw.decision_expected),
    decision_on: isoDate(raw.decision_on),
    todoist_task_ids: asArray(raw.todoist_task_ids),
    reports,
    no_reporting: raw.no_reporting === true || raw.no_reporting === "true",
    work_samples: asArray(raw.work_samples),
    library_items: asArray(raw.library_items),
    documents: asArray(raw.documents),
    created,
    updated: isoDate(raw.updated) || todayISO(),
    status_history: history.length ? history : [{ status, date: created }],
    time_log: Array.isArray(raw.time_log)
      ? (raw.time_log as Record<string, unknown>[])
          .filter((t) => t && typeof t === "object")
          .map((t) => ({ date: isoDate(t.date), minutes: Math.max(0, Math.round(parseNumber(t.minutes) ?? 0)), note: str(t.note) }))
          .filter((t) => t.minutes > 0)
      : [],
  };
  return fm;
}

export function slugOrMe(v: unknown): string {
  const s = str(v).trim();
  if (!s || /^me$/i.test(s)) return ME;
  return slugify(s);
}

export function grantToYaml(fm: GrantFM): Record<string, unknown> {
  const out: Record<string, unknown> = { ...fm };
  const clients = clientsOf(fm);
  out.client = clients[0];
  if (clients.length > 1) out.clients = clients;
  else delete out.clients;
  if (!out.series) delete out.series;
  if (out.recurrence === "none") delete out.recurrence;
  out.reports = fm.reports.map((r) => ({
    title: r.title,
    due: r.due,
    submitted_on: r.submitted_on ?? "",
    todoist_task_id: r.todoist_task_id ?? "",
    notes: r.notes ?? "",
  }));
  return out;
}

/** Apply a status change, appending to status_history. */
export function withStatus(fm: GrantFM, status: Status, date = todayISO()): GrantFM {
  if (fm.status === status) return fm;
  const next: GrantFM = { ...fm, status, status_history: [...fm.status_history, { status, date }] };
  if (status === "submitted" && !next.submitted_on) next.submitted_on = date;
  if ((status === "awarded" || status === "declined") && !next.decision_on) next.decision_on = date;
  if (status === "awarded" && next.amount_awarded === null && next.amount_requested !== null)
    next.amount_awarded = next.amount_requested;
  return next;
}
