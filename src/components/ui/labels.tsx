import { type ReactNode } from "react";
import { STATUS_LABEL, clientsOf, type Grant, type Status } from "../../lib/model";
import { useLookups, useStore } from "../../store";
import { daysUntil, fmtDate } from "../../lib/util";

export function statusColor(s: Status) {
  return `var(--st-${s})`;
}

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className="pill" style={{ ["--c" as string]: statusColor(status) }}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ClientLabel({ slug, hideMe = false }: { slug: string; hideMe?: boolean }) {
  const { client, clientName } = useLookups();
  const filter = useStore((s) => s.clientFilter);
  const hasClients = useStore((s) => (s.data?.clients.length ?? 0) > 1);
  if (!hasClients || filter) return null;
  if (hideMe && slug === "me") return null;
  const c = client(slug);
  return (
    <span className="label" style={{ ["--c" as string]: c?.fm.color || "#8a817c" }}>
      {clientName(slug)}
    </span>
  );
}

/** One label per client a grant is for. */
export function ClientLabels({ fm }: { fm: { client: string; clients?: unknown } }) {
  return (
    <>
      {clientsOf(fm).map((c) => <ClientLabel key={c} slug={c} />)}
    </>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <span className="tags">
      {tags.map((t) => (
        <span key={t} className="tag">
          {t}
        </span>
      ))}
    </span>
  );
}

export function DeadlineText({ g }: { g: Grant }) {
  if (g.fm.deadline_type === "rolling" && !g.fm.deadline) return <span>Rolling</span>;
  if (!g.fm.deadline) return <span className="muted">No deadline</span>;
  const n = daysUntil(g.fm.deadline);
  const urgent = n !== null && n >= 0 && n <= 14 && !["submitted", "awarded", "declined", "withdrawn"].includes(g.fm.status);
  return (
    <span className={urgent ? "warn-text" : undefined} title={g.fm.deadline}>
      {g.fm.deadline_type === "loi" ? "LOI " : ""}
      {fmtDate(g.fm.deadline)}
      {urgent ? ` · ${n === 0 ? "today" : `${n}d`}` : ""}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function WordMeter({ count, limit, unit }: { count: number; limit: number | null; unit: string }) {
  if (!limit) return <span className="muted small num">{count.toLocaleString()} {unit}</span>;
  const pct = Math.min(100, (count / limit) * 100);
  const cls = count > limit ? "over" : pct >= 90 ? "near" : "";
  return (
    <div className="stack" style={{ gap: 3, minWidth: 120 }}>
      <span className={`small num ${count > limit ? "danger-text" : "muted"}`}>
        {count.toLocaleString()} / {limit.toLocaleString()} {unit}
      </span>
      <div className={`meter ${cls}`}>
        <div style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
