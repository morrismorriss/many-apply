import { useLookups, useStore } from "../../store";
import { READINESS_COLUMNS, documentReadiness, expiringDocuments, type ReadinessState } from "../../lib/reportStats";
import { fmtDate, relDays, daysUntil } from "../../lib/util";
import { ReportPanel } from "./ReportPanel";

const READY_LABEL: Record<ReadinessState, string> = { ok: "✓", soon: "Expiring", expired: "Expired", missing: "Missing" };

const READY_CLASS: Record<ReadinessState, string> = { ok: "ok-text", soon: "warn-text", expired: "danger-text", missing: "muted" };

export function ReadinessPanel({ client }: { client: string }) {
  const data = useStore((s) => s.data!);
  const open = useStore((s) => s.openDrawer);
  const go = useStore((s) => s.go);
  const { clientName } = useLookups();
  const clients = data.clients.filter((c) => !client || c.slug === client);
  const rows = documentReadiness(clients, data.documents);
  const expiring = expiringDocuments(data.documents, clients.map((c) => c.slug));
  return (
    <ReportPanel id="documents" wide title="Document readiness">
      <p className="muted small" style={{ marginTop: 0 }}>
        The paperwork funders ask for most. Individual artists usually only need a W-9; organizations and fiscally sponsored projects need more.
        Click a cell to open the document, or <a href="#" onClick={(e) => { e.preventDefault(); go({ screen: "documents" }); }}>add documents</a>.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Client</th>
              {READINESS_COLUMNS.map((c) => <th key={c.label}>{c.label}</th>)}
              <th className="r">Ready</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.client}>
                <td style={{ fontWeight: 550 }}>{clientName(r.client)}</td>
                {r.cells.map((c, i) => (
                  <td
                    key={i}
                    className={`small ${READY_CLASS[c.state]}${c.doc ? " click" : ""}`}
                    title={c.doc ? `${c.doc.fm.title}${c.doc.fm.expires ? ` · expires ${fmtDate(c.doc.fm.expires, { year: true })}` : ""}` : undefined}
                    onClick={() => c.doc && open({ kind: "document", id: c.doc.path })}
                  >
                    {READY_LABEL[c.state]}
                  </td>
                ))}
                <td className="r num">{r.ready} of {READINESS_COLUMNS.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {expiring.length > 0 && (
        <>
          <h3 className="small soft" style={{ marginTop: 14 }}>Expired or expiring in the next 60 days</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {expiring.map((d) => (
              <li key={d.path}>
                <a href="#" onClick={(e) => { e.preventDefault(); open({ kind: "document", id: d.path }); }}>{d.fm.title}</a>
                <span className="muted"> · {clientName(d.path.split("/")[0])} · {(daysUntil(d.fm.expires) ?? 0) < 0 ? "expired" : "expires"} {relDays(daysUntil(d.fm.expires))}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </ReportPanel>
  );
}
