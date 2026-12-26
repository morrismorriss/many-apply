import { useState } from "react";
import { useGrants, useStore } from "../store";
import { GrantCard, statusColor } from "../components/ui";
import { GrantTable } from "../components/GrantTable";
import { QuickAdd } from "../components/QuickAdd";
import { STATUSES, STATUS_LABEL, type Status } from "../lib/model";
import { renewals } from "../lib/series";
import { fmtDate, fmtMoney, relDays } from "../lib/util";
import { errorText } from "../lib/platform";

export function Pipeline() {
  const grants = useGrants();
  const setStatus = useStore((s) => s.setStatus);
  const startNextCycle = useStore((s) => s.startNextCycle);
  const openDrawer = useStore((s) => s.openDrawer);
  const toast = useStore((s) => s.toast);
  const upcoming = renewals(grants);
  const [view, setView] = useState<"board" | "table">("board");
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const [showClosed, setShowClosed] = useState(true);
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const cols = showClosed ? STATUSES : STATUSES.filter((s) => !["declined", "withdrawn"].includes(s));
  const soon = upcoming.filter((r) => r.days <= 180).slice(0, 4);

  const startRenewal = async (folder: string) => {
    if (starting) return;
    setStarting(folder);
    try {
      const g = await startNextCycle(folder);
      if (!g) return;
      toast(`Started ${g.fm.title}`);
      openDrawer({ kind: "grant", id: g.folder });
    } catch (e) {
      toast(`Couldn't start the next cycle: ${errorText(e)}`, "error");
    } finally {
      setStarting(null);
    }
  };

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>Pipeline</h1>
          <div className="sub">Drag a card to change its status.</div>
        </div>
        <span className="spacer" />
        <label className="check small">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show declined & withdrawn
        </label>
        <div className="seg">
          <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
          <button className={view === "table" ? "on" : ""} onClick={() => setView("table")}>Table</button>
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}>+ New</button>
      </div>
      {soon.length > 0 && (
        <div className="panel" style={{ marginBottom: 14, padding: "10px 14px" }}>
          <div className="row" style={{ marginBottom: 4 }}>
            <h2 style={{ margin: 0 }}>Renewals</h2>
            <span className="muted small">Annual opportunities coming round again. Verify the date before applying.</span>
          </div>
          <div className="stack" style={{ gap: 4 }}>
            {soon.map((r) => (
              <div key={r.key} className="row">
                <span className="label" style={{ ["--c" as string]: "var(--accent)", minWidth: 34 }}>↻</span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="ellipsis" style={{ fontWeight: 550 }}>{r.latest.fm.title}</div>
                  <div className="small soft">
                    Expected {fmtDate(r.nextDeadline, { year: true })} ({relDays(r.days)}) — verify it on the funder's page
                  </div>
                </div>
                <button className="btn small" disabled={starting !== null} onClick={() => void startRenewal(r.latest.folder)}>
                  {starting === r.latest.folder ? "Starting…" : "Start next cycle"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {view === "table" ? (
        <GrantTable grants={grants.filter((g) => cols.includes(g.fm.status))} />
      ) : (
        <div className="board">
          {cols.map((s) => {
            const items = grants
              .filter((g) => g.fm.status === s)
              .sort((a, b) => (a.fm.deadline || "9999").localeCompare(b.fm.deadline || "9999"));
            const total = items.reduce((t, g) => t + ((s === "awarded" ? g.fm.amount_awarded : g.fm.amount_requested) ?? 0), 0);
            return (
              <div
                key={s}
                className={`column${over === s ? " drop" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(s);
                }}
                onDragLeave={() => setOver((o) => (o === s ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  const folder = e.dataTransfer.getData("text/plain") || drag;
                  setOver(null);
                  setDrag(null);
                  if (folder) void setStatus(folder, s);
                }}
              >
                <div className="column-head">
                  <span className="pill" style={{ ["--c" as string]: statusColor(s) }}>{STATUS_LABEL[s]}</span>
                  <span className="n">{items.length}</span>
                  <span className="grow" />
                  {total > 0 && <span className="n small num">{fmtMoney(total, "USD", true)}</span>}
                </div>
                {items.map((g) => (
                  <GrantCard
                    key={g.folder}
                    g={g}
                    draggable
                    dragging={drag === g.folder}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", g.folder);
                      e.dataTransfer.effectAllowed = "move";
                      setDrag(g.folder);
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                  />
                ))}
              </div>
            );
          })}
        </div>
      )}
      {adding && <QuickAdd status="planning" onClose={() => setAdding(false)} />}
    </div>
  );
}
