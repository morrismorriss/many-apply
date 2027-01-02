import { useState } from "react";
import { useStore } from "../../store";
import { InlineDate, InlineText, Modal } from "../ui";
import { confirmAction } from "../dialogs";
import { type Grant, type ReportDate } from "../../lib/model";
import { todayISO } from "../../lib/util";

export function Reports({ g }: { g: Grant }) {
  const update = useStore((s) => s.updateGrant);
  const addReport = useStore((s) => s.addReport);
  const [adding, setAdding] = useState(false);
  const setReport = (i: number, patch: Partial<ReportDate>) =>
    update(g.folder, (x) => ({ ...x, fm: { ...x.fm, reports: x.fm.reports.map((r, j) => (j === i ? { ...r, ...patch } : r)) } }));
  return (
    <section>
      <h3>
        Reports <span className="spacer" />
        <button className="btn small" onClick={() => setAdding(true)}>
          + Add reporting date
        </button>
      </h3>
      {g.fm.reports.length === 0 && (
        <>
          <label className="check small" style={{ marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={g.fm.no_reporting}
              onChange={(e) => update(g.folder, (x) => ({ ...x, fm: { ...x.fm, no_reporting: e.target.checked } }))}
            />
            No reporting needed
          </label>
          {!g.fm.no_reporting && (
            <div className="callout small">Got your reporting dates? Add them here, whenever they arrive. Usually they're in the award email.</div>
          )}
        </>
      )}
      <div className="stack" style={{ gap: 6 }}>
        {g.fm.reports.map((r, i) => (
          <div key={i} className="panel" style={{ padding: "8px 12px" }}>
            <div className="row">
              <label className="check" title={r.submitted_on ? `Submitted ${r.submitted_on}` : "Mark as submitted"}>
                <input type="checkbox" checked={!!r.submitted_on} onChange={(e) => setReport(i, { submitted_on: e.target.checked ? todayISO() : null })} />
              </label>
              <div className="grow">
                <InlineText value={r.title} onSave={(title) => setReport(i, { title: title || "Report" })} />
              </div>
              <div style={{ width: 150 }}>
                <InlineDate value={r.due} label="Report due" onSave={(due) => setReport(i, { due })} />
              </div>
              <button
                className="icon-btn"
                title="Remove"
                onClick={async () => (await confirmAction("Remove this reporting date?")) && update(g.folder, (x) => ({ ...x, fm: { ...x.fm, reports: x.fm.reports.filter((_, j) => j !== i) } }))}
              >
                ×
              </button>
            </div>
            <InlineText multiline value={r.notes ?? ""} placeholder="Notes: where this date came from (paste the email text)" onSave={(notes) => setReport(i, { notes })} />
            {r.todoist_task_id && <span className="muted small">In Todoist</span>}
          </div>
        ))}
      </div>
      {adding && (
        <AddReport
          onClose={() => setAdding(false)}
          onAdd={async (r) => {
            setAdding(false);
            await addReport(g.folder, r);
          }}
        />
      )}
    </section>
  );
}

function AddReport({ onClose, onAdd }: { onClose: () => void; onAdd: (r: ReportDate) => void }) {
  const [title, setTitle] = useState("Final report");
  const [due, setDue] = useState("");
  const [notes, setNotes] = useState("");
  return (
    <Modal
      title="Add reporting date"
      onClose={onClose}
      actions={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!due} onClick={() => onAdd({ title: title.trim() || "Report", due, notes: notes.trim() || null, submitted_on: null, todoist_task_id: null })}>
            Add
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="row">
          <label className="field grow">
            Report
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} list="report-titles" />
            <datalist id="report-titles">
              <option value="Interim report" />
              <option value="Final report" />
              <option value="Financial report" />
              <option value="Narrative report" />
            </datalist>
          </label>
          <label className="field">
            Due
            <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        </div>
        <label className="field">
          Notes (optional)
          <textarea className="textarea" value={notes} placeholder="Paste the award email text, or where this date came from" onChange={(e) => setNotes(e.target.value)} />
        </label>
        <span className="muted small">If Todoist is connected, a task is added for the due date, plus a reminder before it.</span>
      </div>
    </Modal>
  );
}
