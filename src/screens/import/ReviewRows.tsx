import { Fragment } from "react";
import { InlineText, StatusPill } from "../../components/ui";
import type { Mapping, PreviewRow } from "../../lib/csvImport";
import { fmtDate, fmtMoney } from "../../lib/util";
import type { ImportFile } from "./types";

/** Check, edit or remove rows, then import them. */
export function ReviewRows({ file, mapping, setMapping, preview, editing, setEditing, shown, setShown, removeRow, editCell, busy, doImport }: {
  file: ImportFile;
  mapping: Mapping;
  setMapping: (m: Mapping) => void;
  preview: PreviewRow[];
  editing: number | null;
  setEditing: (i: number | null) => void;
  shown: number;
  setShown: (n: number) => void;
  removeRow: (i: number) => void;
  editCell: (i: number, header: string, value: string) => void;
  busy: boolean;
  doImport: () => void;
}) {
  const hasTitle = Object.values(mapping.columns).includes("title");
  const dupes = preview.filter((p) => p.duplicateOf).length;
  const errors = preview.filter((p) => p.error).length;
  const warnings = preview.filter((p) => p.warnings.length).length;
  return (
    <div className="panel">
      <h2>Review rows <span className="muted small" style={{ fontWeight: 400 }}>edit or remove rows before importing. Your original file isn't changed.</span></h2>
      <div className="row wrap small" style={{ marginBottom: 10 }}>
        {errors > 0 && <span className="danger-text">{errors} without a title (will be skipped)</span>}
        {warnings > 0 && <span className="warn-text">{warnings} with warnings</span>}
        {dupes > 0 && (
          <span className="row">
            <span className="warn-text">{dupes} look like grants you already have.</span>
            <div className="seg">
              <button className={mapping.duplicate === "skip" ? "on" : ""} onClick={() => setMapping({ ...mapping, duplicate: "skip" })}>Skip them</button>
              <button className={mapping.duplicate === "merge" ? "on" : ""} onClick={() => setMapping({ ...mapping, duplicate: "merge" })}>Merge into existing</button>
            </div>
          </span>
        )}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="table small">
          <thead>
            <tr><th>Row</th><th>Title</th><th>Funder</th><th>Deadline</th><th className="r">Amount</th><th>Status</th><th>Notes</th><th /></tr>
          </thead>
          <tbody>
            {preview.slice(0, shown).map((p) => (
              <Fragment key={file.lines[p.index]}>
              <tr style={p.error ? { opacity: 0.55 } : undefined}>
                <td className="muted">{file.lines[p.index]}</td>
                <td style={{ fontWeight: 550 }}>{p.fm.title ?? <span className="danger-text">Missing</span>}</td>
                <td>{p.funderName ?? ""}</td>
                <td>{p.fm.deadline ? fmtDate(p.fm.deadline, { year: true }) : ""}</td>
                <td className="r num">{p.fm.amount_requested != null ? fmtMoney(p.fm.amount_requested) : ""}</td>
                <td>{p.fm.status && <StatusPill status={p.fm.status} />}</td>
                <td className="small">
                  {p.error && <div className="danger-text">{p.error}</div>}
                  {p.duplicateOf && <div className="warn-text">Duplicate · will {mapping.duplicate}</div>}
                  {p.warnings.map((w, i) => <div key={i} className="warn-text">{w}</div>)}
                </td>
                <td className="r" style={{ whiteSpace: "nowrap" }}>
                  <button className="btn small ghost" onClick={() => setEditing(editing === p.index ? null : p.index)}>
                    {editing === p.index ? "Done" : "Edit"}
                  </button>
                  <button className="icon-btn" title="Remove this row from the import" onClick={() => removeRow(p.index)}>×</button>
                </td>
              </tr>
              {editing === p.index && (
                <tr className="edit-rows">
                  <td />
                  <td colSpan={7}>
                    <div className="props" style={{ margin: "4px 0 10px" }}>
                      {file.csv.headers.map((h) => (
                        <Fragment key={h}>
                          <div className="k">{h}</div>
                          <div className="v">
                            <InlineText value={file.csv.rows[p.index]?.[h] ?? ""} placeholder="Empty" onSave={(v) => editCell(p.index, h, v)} />
                          </div>
                        </Fragment>
                      ))}
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {preview.length > shown && (
        <button className="btn small ghost" style={{ marginTop: 8 }} onClick={() => setShown(shown + 100)}>
          Show more ({preview.length - shown} more rows)
        </button>
      )}
      <div className="row" style={{ marginTop: 14 }}>
        <span className="grow muted small">
          Writes one folder per row in grants/. A log is saved in .manyapply/imports/ so you can undo.
        </span>
        <button className="btn primary" disabled={!hasTitle || busy} onClick={doImport}>
          Import {preview.length - errors - (mapping.duplicate === "skip" ? dupes : 0)} rows
        </button>
      </div>
    </div>
  );
}
