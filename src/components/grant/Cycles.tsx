import { useState } from "react";
import { useStore } from "../../store";
import { Modal, StatusPill } from "../ui";
import { type Grant } from "../../lib/model";
import { cycleYear, nextCycleDeadline, renewalFor, seriesKey, seriesMembers } from "../../lib/series";
import { fmtDate, fmtMoney, fromISO } from "../../lib/util";
import { errorText } from "../../lib/platform";
import { openExternalSafe } from "./openExternalSafe";

export function Cycles({ g }: { g: Grant }) {
  const all = useStore((s) => s.data?.grants);
  const open = useStore((s) => s.openDrawer);
  const startNextCycle = useStore((s) => s.startNextCycle);
  const toast = useStore((s) => s.toast);
  const [starting, setStarting] = useState(false);
  const members = seriesMembers(all ?? [], seriesKey(g));
  const latest = members[members.length - 1];
  const index = members.findIndex((m) => m.folder === g.folder);
  const isLatest = latest?.folder === g.folder;
  const nextMember = isLatest || index < 0 ? null : members[index + 1] ?? null;
  const renewal = renewalFor(members);
  if (g.fm.recurrence !== "annual" && members.length < 2) return null;
  const canStart = isLatest && g.fm.recurrence === "annual";
  const projected = canStart ? renewal?.nextDeadline ?? nextCycleDeadline(g.fm.deadline) : null;

  return (
    <section>
      <div className="row">
        <h3 style={{ margin: 0 }}>This opportunity over the years</h3>
        <span className="spacer" />
        {canStart && (
          <button className="btn small" onClick={() => setStarting(true)}>
            ↻ Start next cycle
          </button>
        )}
      </div>
      {projected && (
        <p className="muted small" style={{ marginTop: 4 }}>
          Next cycle expected: {fmtDate(projected, { year: true })}. Verify it on the funder's page before applying.
        </p>
      )}
      {!isLatest && nextMember && (
        <p className="muted small" style={{ marginTop: 4 }}>
          The next cycle is already tracked: {nextMember.fm.title}.
        </p>
      )}
      <div className="stack" style={{ gap: 2, marginTop: 6 }}>
        {members.map((m) => (
          <div
            key={m.folder}
            className="row"
            style={{ cursor: "pointer" }}
            onClick={() => open({ kind: "grant", id: m.folder })}
          >
            <span className="muted num" style={{ width: 54 }}>{cycleYear(m) ?? "—"}</span>
            <StatusPill status={m.fm.status} />
            <span className="grow ellipsis" style={{ fontWeight: m.folder === g.folder ? 600 : 400 }}>{m.fm.title}</span>
            <span className="small muted num">
              {fmtMoney(m.fm.status === "awarded" ? m.fm.amount_awarded : m.fm.amount_requested, m.fm.currency, true)}
            </span>
          </div>
        ))}
      </div>
      {starting && (
        <StartNextCycleDialog
          source={g}
          projected={projected}
          onClose={() => setStarting(false)}
          onStart={async (deadline, copyDrafts, copyBudget) => {
            try {
              const next = await startNextCycle(g.folder, { deadline, copyDrafts, copyBudget });
              setStarting(false);
              if (next) {
                toast(`Started ${next.fm.title}`);
                open({ kind: "grant", id: next.folder });
              }
            } catch (e) {
              setStarting(false);
              toast(`Couldn't start the next cycle: ${errorText(e)}`, "error");
            }
          }}
        />
      )}
    </section>
  );
}

function StartNextCycleDialog({ source, projected, onClose, onStart }: {
  source: Grant;
  projected: string | null;
  onClose: () => void;
  onStart: (deadline: string, copyDrafts: boolean, copyBudget: boolean) => Promise<void>;
}) {
  const [deadline, setDeadline] = useState(projected ?? "");
  const [copyDrafts, setCopyDrafts] = useState(true);
  const [copyBudget, setCopyBudget] = useState(true);
  const [busy, setBusy] = useState(false);
  const year = fromISO(deadline)?.getFullYear();

  return (
    <Modal
      title="Start the next cycle"
      width={520}
      onClose={onClose}
      actions={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button
            className="btn primary"
            disabled={busy || !deadline}
            onClick={async () => {
              setBusy(true);
              try {
                await onStart(deadline, copyDrafts, copyBudget);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Starting…" : "Start application"}
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Copies the details from {source.fm.title} and starts in <b>Researching</b>, so you can review it before planning. Last year's submitted text stays with last year's file; copy the drafts to carry writing forward.
      </p>
      <label className="field">
        Deadline
        <input className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      </label>
      {deadline && (
        <p className="muted small" style={{ marginTop: 0 }}>
          {projected && deadline === projected ? "This date is a projection from the last cycle. " : ""}
          Verify it on the funder's page
          {source.fm.url ? (
            <>
              {" "}
              (<a href={source.fm.url} onClick={(e) => { e.preventDefault(); openExternalSafe(source.fm.url); }}>{source.fm.url}</a>)
            </>
          ) : null}
          .
        </p>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <label className="check small">
          <input type="checkbox" checked={copyDrafts} onChange={(e) => setCopyDrafts(e.target.checked)} /> Copy last year's drafts
        </label>
        <label className="check small">
          <input type="checkbox" checked={copyBudget} onChange={(e) => setCopyBudget(e.target.checked)} /> Copy last year's budget
        </label>
      </div>
      <p className="muted small">
        Status, submitted and decision dates, amounts awarded, reports and time are cleared.
        {year && /\b(19|20)\d{2}\b/.test(source.fm.title) ? ` The title's year becomes ${year}.` : ""}
      </p>
    </Modal>
  );
}
