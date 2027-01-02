import { useStore } from "../../store";
import type { ReactNode } from "react";

/** Every report panel, in the order they appear. */
export const REPORTS = [
  { id: "year", title: "Year in review" },
  { id: "requested-awarded", title: "Requested vs. awarded" },
  { id: "turnaround", title: "Average turnaround and by client" },
  { id: "win-type", title: "Win rate by type" },
  { id: "win-funder-type", title: "Win rate by funder type" },
  { id: "by-funder", title: "Funding by funder" },
  { id: "deadlines", title: "Deadlines by month" },
  { id: "giving", title: "Individual giving" },
  { id: "documents", title: "Document readiness" },
] as const;

export type ReportId = (typeof REPORTS)[number]["id"];

export function ReportPanel({ id, title, wide, actions, children }: { id: ReportId; title: ReactNode; wide?: boolean; actions?: ReactNode; children: ReactNode }) {
  const update = useStore((s) => s.updateSettings);
  return (
    <div className={`panel${wide ? " span-2" : ""}`}>
      <h2 className="report-h">
        <span className="grow">{title}</span>
        {actions}
        <button
          className="icon-btn report-hide"
          title="Hide this report (turn it back on from Choose reports)"
          aria-label={`Hide ${REPORTS.find((r) => r.id === id)?.title}`}
          onClick={() => void update((x) => ({ ...x, hiddenReports: [...new Set([...x.hiddenReports, id])] }))}
        >
          ×
        </button>
      </h2>
      {children}
    </div>
  );
}

export function Big({ v, k, onClick }: { v: string; k: string; onClick?: () => void }) {
  return (
    <div className="stat" onClick={onClick} style={onClick ? { cursor: "pointer" } : undefined}>
      <div className="v">{v}</div>
      <div className="k">{k}</div>
    </div>
  );
}
