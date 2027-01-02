import { useStore } from "../store";
import {
  ClientMultiSelect,
  FunderSelect,
  InlineDate,
  InlineNumber,
  InlineSelect,
  InlineText,
  StatusPill,
  TagInput,
  useAllTags,
} from "./ui";
import { DEADLINE_TYPES, GRANT_TYPES, RECURRENCES, RECURRENCE_LABEL, STATUSES, STATUS_LABEL, type GrantFM, clientsOf } from "../lib/model";
import { bodySection, setBodySection, GRANT_ORDER } from "../lib/vault";
import { nextCycleDeadline } from "../lib/series";
import { fmtDate } from "../lib/util";
import { Materials } from "./Materials";
import { openExternalSafe } from "./grant/openExternalSafe";
import { Cycles } from "./grant/Cycles";
import { SubmittedText } from "./grant/SubmittedText";
import { TimeLog } from "./grant/TimeLog";
import { Questions } from "./grant/Questions";
import { Reports } from "./grant/Reports";
import { BudgetSummary } from "./grant/BudgetSummary";
import { Todoist } from "./grant/Todoist";
import { ReviewExport } from "./grant/ReviewExport";

export function GrantDrawer({ folder }: { folder: string }) {
  const g = useStore((s) => s.data?.grants.find((x) => x.folder === folder));
  const update = useStore((s) => s.updateGrant);
  const setStatus = useStore((s) => s.setStatus);
  const setRecurrence = useStore((s) => s.setRecurrence);
  const del = useStore((s) => s.deleteGrant);
  const go = useStore((s) => s.go);
  const tags = useAllTags();

  if (!g) return <p className="muted">This application isn't in the vault any more.</p>;
  const f = g.fm;
  const set = (patch: Partial<GrantFM>) => update(folder, (x) => ({ ...x, fm: { ...x.fm, ...patch } }));
  const projected = f.recurrence === "annual" ? nextCycleDeadline(f.deadline) : null;
  const setBody = (heading: string, text: string) => update(folder, (x) => ({ ...x, body: setBodySection(x.body, heading, text) }));
  const extras = Object.keys(f).filter((k) => !GRANT_ORDER.includes(k));

  return (
    <div>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <InlineText className="drawer-title" value={f.title} onSave={(v) => v && set({ title: v })} />
        <button className={`icon-btn ${f.starred ? "star" : ""}`} title="Star" onClick={() => set({ starred: !f.starred })} style={{ marginTop: 6 }}>
          {f.starred ? "★" : "☆"}
        </button>
      </div>
      <div className="row wrap" style={{ marginTop: 8 }}>
        <select
          className="select"
          style={{ width: "auto" }}
          aria-label="Status"
          value={f.status}
          onChange={(e) => setStatus(folder, e.target.value as GrantFM["status"])}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <StatusPill status={f.status} />
        {f.status === "researching" && (
          <button className="btn small" onClick={() => setStatus(folder, "planning")}>
            Move to Pipeline →
          </button>
        )}
        <span className="grow" />
        <ReviewExport g={g} />
        <button className="btn small" onClick={() => go({ screen: "budget", folder })}>
          Budget
        </button>
      </div>

      <section>
        <div className="props">
          <div className="k">For</div>
          <div className="v">
            <ClientMultiSelect value={clientsOf(f)} label="Add who it's for" onChange={(clients) => set({ client: clients[0], clients })} />
          </div>
          <div className="k">Funder</div>
          <div className="v">
            <FunderSelect value={f.funder} onChange={(funder) => set({ funder })} />
          </div>
          <div className="k">Type</div>
          <div className="v">
            <InlineSelect value={f.type} options={GRANT_TYPES} onSave={(type) => set({ type })} />
          </div>
          <div className="k">Link</div>
          <div className="v">
            <InlineText value={f.url} placeholder="https://" onSave={(url) => set({ url })} />
            {f.url && (
              <button className="icon-btn" title="Open link" onClick={() => openExternalSafe(f.url)}>
                ↗
              </button>
            )}
          </div>
          <div className="k">Deadline</div>
          <div className="v">
            <InlineDate value={f.deadline} label="Deadline" onSave={(deadline) => set({ deadline })} />
            <InlineSelect
              value={f.deadline_type}
              options={DEADLINE_TYPES}
              labels={{ fixed: "Fixed", rolling: "Rolling", loi: "LOI" }}
              onSave={(deadline_type) => set({ deadline_type })}
            />
          </div>
          <div className="k">Repeats</div>
          <div className="v">
            <InlineSelect
              value={f.recurrence}
              options={RECURRENCES}
              labels={RECURRENCE_LABEL}
              onSave={(recurrence) => setRecurrence(folder, recurrence)}
            />
            {projected && (
              <span className="muted small">
                Next cycle ≈ {fmtDate(projected, { year: true })} — verify it
              </span>
            )}
          </div>
          <div className="k">Requested</div>
          <div className="v">
            <InlineNumber value={f.amount_requested} prefix="$" placeholder="Empty" onSave={(amount_requested) => set({ amount_requested })} />
          </div>
          <div className="k">Max award</div>
          <div className="v">
            <InlineNumber value={f.max_award} prefix="$" placeholder="Empty" onSave={(max_award) => set({ max_award })} />
          </div>
          {(f.status === "awarded" || f.amount_awarded !== null) && (
            <>
              <div className="k">Awarded</div>
              <div className="v">
                <InlineNumber value={f.amount_awarded} prefix="$" placeholder="Empty" onSave={(amount_awarded) => set({ amount_awarded })} />
              </div>
            </>
          )}
          <div className="k">Currency</div>
          <div className="v">
            <InlineText value={f.currency} onSave={(currency) => set({ currency: currency.toUpperCase() || "USD" })} />
          </div>
          <div className="k">Project</div>
          <div className="v">
            <InlineText value={f.project} placeholder="Empty" onSave={(project) => set({ project })} />
          </div>
          <div className="k">Location</div>
          <div className="v">
            <InlineText value={f.location} placeholder="Empty" onSave={(location) => set({ location })} />
          </div>
          <div className="k">Tags</div>
          <div className="v">
            <TagInput value={f.tags} suggestions={tags} onSave={(t) => set({ tags: t })} />
          </div>
          <div className="k">Submitted</div>
          <div className="v">
            <InlineDate value={f.submitted_on} label="Submitted on" onSave={(submitted_on) => set({ submitted_on })} />
          </div>
          <div className="k">Decision expected</div>
          <div className="v">
            <InlineDate value={f.decision_expected} label="Decision expected" onSave={(decision_expected) => set({ decision_expected })} />
          </div>
          <div className="k">Decision on</div>
          <div className="v">
            <InlineDate value={f.decision_on} label="Decision on" onSave={(decision_on) => set({ decision_on })} />
          </div>
          {extras.map((k) => (
            <ExtraField key={k} k={k} value={f[k]} onSave={(v) => set({ [k]: v } as Partial<GrantFM>)} />
          ))}
        </div>
      </section>

      <SubmittedText folder={folder} />

      <Cycles g={g} />

      <TimeLog g={g} />

      {(f.status === "awarded" || f.reports.length > 0) && <Reports g={g} />}

      <Questions g={g} />

      <Materials g={g} />

      <BudgetSummary g={g} />

      <section>
        <h3>Eligibility</h3>
        <InlineText multiline value={bodySection(g.body, "Eligibility")} placeholder="Who can apply, what's required…" onSave={(v) => setBody("Eligibility", v)} />
      </section>

      <section>
        <h3>Notes</h3>
        <InlineText multiline value={bodySection(g.body, "Notes")} placeholder="Anything worth remembering" onSave={(v) => setBody("Notes", v)} />
      </section>

      <Todoist g={g} />

      <section>
        <h3>Status history</h3>
        <div className="stack" style={{ gap: 4 }}>
          {[...f.status_history].reverse().map((h, i) => (
            <div key={i} className="row small">
              <span className="muted num" style={{ width: 100 }}>
                {fmtDate(h.date, { year: true })}
              </span>
              <StatusPill status={h.status} />
            </div>
          ))}
        </div>
      </section>

      <section className="row">
        <span className="muted small grow">
          grants/{folder}/grant.md · created {fmtDate(f.created, { year: true })}
        </span>
        <button
          className="btn small danger"
          title="Moves it to .manyapply/trash/ in your vault. You can undo."
          onClick={() => void del(folder)}
        >
          Delete
        </button>
      </section>
    </div>
  );
}

function ExtraField({ k, value, onSave }: { k: string; value: unknown; onSave: (v: unknown) => void }) {
  const isObj = value !== null && typeof value === "object";
  return (
    <>
      <div className="k" title="Extra field (kept from an import or a hand edit)">
        {k.replace(/_/g, " ")}
      </div>
      <div className="v">
        {isObj ? (
          <code className="small">{JSON.stringify(value)}</code>
        ) : (
          <InlineText value={value === null || value === undefined ? "" : String(value)} onSave={(v) => onSave(v)} />
        )}
      </div>
    </>
  );
}
