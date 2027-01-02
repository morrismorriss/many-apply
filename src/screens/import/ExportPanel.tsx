import { useLookups, useStore } from "../../store";
import { exportGrantsCsv, starterTemplateCsv } from "../../lib/csvImport";
import { saveFile } from "../../lib/platform";

/** Save every application as a CSV, or get the empty template. */
export function ExportPanel() {
  const grants = useStore((s) => s.data!.grants);
  const toast = useStore((s) => s.toast);
  const { funderName, clientName } = useLookups();
  return (
    <div className="panel">
      <h2>Export</h2>
      <p className="soft small" style={{ marginTop: 0 }}>All your applications as a CSV in the template format. You're never locked in.</p>
      <div className="row">
        <button
          className="btn"
          onClick={async () => {
            const p = await saveFile("many-apply-export.csv", exportGrantsCsv(grants, funderName, clientName), "text/csv");
            if (p) toast(`Exported ${grants.length} applications`);
          }}
        >
          Export all applications
        </button>
        <button className="btn ghost" onClick={() => saveFile("many-apply-template.csv", starterTemplateCsv(), "text/csv")}>
          Download starter template
        </button>
      </div>
    </div>
  );
}
