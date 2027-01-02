import { useStore } from "../../store";
import { autoMapping, EXTRA, IMPORT_FIELDS, NOTES, type Mapping } from "../../lib/csvImport";
import type { ImportFile } from "./types";

const FIELD_OPTIONS = [
  ...IMPORT_FIELDS.filter((f) => !f.key.startsWith("report_")).map((f) => ({ key: f.key, label: f.label })),
  { key: "report_1_title", label: "Report 1 title" },
  { key: "report_1_due", label: "Report 1 due" },
  { key: "report_2_title", label: "Report 2 title" },
  { key: "report_2_due", label: "Report 2 due" },
  { key: "report_3_title", label: "Report 3 title" },
  { key: "report_3_due", label: "Report 3 due" },
];

/** Choose which field each column of the file goes to. */
export function MatchColumns({ file, mapping, setMapping, setCol, onCancel }: {
  file: ImportFile;
  mapping: Mapping;
  setMapping: (m: Mapping) => void;
  setCol: (header: string, field: string) => void;
  onCancel: () => void;
}) {
  const presets = useStore((s) => s.data!.settings.importPresets);
  const hasTitle = Object.values(mapping.columns).includes("title");
  return (
    <div className="panel">
      <h2>
        {file.name} <span className="muted small" style={{ fontWeight: 400 }}>{file.csv.rows.length} rows{file.total > file.csv.rows.length ? ` (${file.total - file.csv.rows.length} removed)` : ""} · {file.csv.delimiter === ";" ? "semicolons" : file.csv.delimiter === "\t" ? "tabs" : "commas"}</span>
        <span className="grow" />
        {presets.length > 0 && (
          <select
            className="select"
            style={{ width: "auto" }}
            value=""
            onChange={(e) => {
              const p = presets.find((x) => x.name === e.target.value);
              if (p) setMapping(autoMapping(file.csv, p));
            }}
          >
            <option value="">Use a saved mapping…</option>
            {presets.map((p) => <option key={p.name}>{p.name}</option>)}
          </select>
        )}
        <button className="btn small ghost" onClick={onCancel}>Cancel</button>
      </h2>
      <h3 style={{ marginBottom: 8 }}>Match columns</h3>
      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr><th>Your column</th><th>Sample</th><th>Many Apply field</th></tr>
          </thead>
          <tbody>
            {file.csv.headers.map((h) => (
              <tr key={h}>
                <td style={{ fontWeight: 550 }}>{h}</td>
                <td className="muted small ellipsis" style={{ maxWidth: 220 }}>
                  {file.csv.rows.map((r) => r[h]).find((v) => v?.trim()) ?? ""}
                </td>
                <td style={{ width: 240 }}>
                  <select className="select" value={mapping.columns[h] ?? ""} onChange={(e) => setCol(h, e.target.value)}>
                    <option value="">Skip this column</option>
                    <option value={EXTRA}>Keep as an extra field</option>
                    <option value={NOTES}>Add to notes</option>
                    <optgroup label="Fields">
                      {FIELD_OPTIONS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                    </optgroup>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!hasTitle && <p className="danger-text small">Choose which column is the title.</p>}
      <div className="row small" style={{ marginTop: 12 }}>
        <span className="soft">Dates like 2/1/2027 mean</span>
        <div className="seg">
          <button className={mapping.dateOrder === "us" ? "on" : ""} onClick={() => setMapping({ ...mapping, dateOrder: "us" })}>Feb 1 (US)</button>
          <button className={mapping.dateOrder === "dayfirst" ? "on" : ""} onClick={() => setMapping({ ...mapping, dateOrder: "dayfirst" })}>Jan 2 (day first)</button>
        </div>
      </div>
    </div>
  );
}
