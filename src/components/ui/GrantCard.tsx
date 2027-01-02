import { type ReactNode } from "react";
import { type Grant } from "../../lib/model";
import { useLookups, useStore } from "../../store";
import { fmtMoney } from "../../lib/util";
import { ClientLabels, DeadlineText } from "./labels";

export function GrantCard({ g, draggable, onDragStart, onDragEnd, dragging, footer }: {
  g: Grant;
  footer?: ReactNode;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  dragging?: boolean;
}) {
  const open = useStore((s) => s.openDrawer);
  const update = useStore((s) => s.updateGrant);
  const { funderName } = useLookups();
  return (
    <div
      className={`card${dragging ? " dragging" : ""}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={() => open({ kind: "grant", id: g.folder })}
    >
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="title grow">{g.fm.title}</div>
        <button
          className={`icon-btn ${g.fm.starred ? "star" : ""}`}
          style={{ width: 22, height: 22, marginTop: -2 }}
          title={g.fm.starred ? "Unstar" : "Star"}
          onClick={(e) => {
            e.stopPropagation();
            void update(g.folder, (x) => ({ ...x, fm: { ...x.fm, starred: !x.fm.starred } }));
          }}
        >
          {g.fm.starred ? "★" : "☆"}
        </button>
      </div>
      <div className="soft small ellipsis">{funderName(g.fm.funder) || <span className="muted">No funder</span>}</div>
      <div className="meta">
        <DeadlineText g={g} />
        {(g.fm.amount_requested ?? g.fm.max_award) !== null && (
          <span className="num">{fmtMoney(g.fm.amount_awarded ?? g.fm.amount_requested ?? g.fm.max_award, g.fm.currency, true)}</span>
        )}
        <ClientLabels fm={g.fm} />
      </div>
      {footer && (
        <div className="row" style={{ marginTop: 10, justifyContent: "flex-end" }} onClick={(e) => e.stopPropagation()}>
          {footer}
        </div>
      )}
    </div>
  );
}
