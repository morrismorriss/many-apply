import { useEffect, useMemo, useState } from "react";
import { useStore } from "../../store";
import { Modal, WordMeter } from "../ui";
import { type Grant, type Question } from "../../lib/model";
import { addQuestionToBody, parseQuestions, readDraft } from "../../lib/vault";
import { suggestFor } from "../../lib/library";
import { slugify, wordCount } from "../../lib/util";

export function Questions({ g }: { g: Grant }) {
  const fs = useStore((s) => s.fs);
  const library = useStore((s) => s.data?.library ?? []);
  const update = useStore((s) => s.updateGrant);
  const mutate = useStore((s) => s.mutate);
  const go = useStore((s) => s.go);
  const openDrawer = useStore((s) => s.openDrawer);
  const qs = useMemo(() => parseQuestions(g.body), [g.body]);
  const [counts, setCounts] = useState<Record<string, { words: number; chars: number }>>({});
  const [adding, setAdding] = useState(false);
  const [openSug, setOpenSug] = useState<string | null>(null);

  useEffect(() => {
    if (!fs) return;
    let live = true;
    void Promise.all(
      qs.filter((q) => q.draft).map(async (q) => {
        const t = await readDraft(fs, g.folder, q.draft!);
        return [q.draft!, { words: wordCount(t), chars: t.trim().length }] as const;
      }),
    ).then((r) => live && setCounts(Object.fromEntries(r)));
    return () => {
      live = false;
    };
  }, [fs, g.folder, g.lastEdited, qs]);

  const ensureDraft = async (q: Question): Promise<string> => {
    if (q.draft) return q.draft;
    const path = `drafts/${q.number.padStart(2, "0")}-${slugify(q.title, 40)}.md`;
    await update(g.folder, (x) => ({
      ...x,
      body: x.body.replace(
        new RegExp(`(^###\\s+(?:${q.number}[.)]\\s*)?${q.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*$)`, "m"),
        `$1\nDraft: ${path}`,
      ),
    }));
    return path;
  };

  const openDraft = async (q: Question) => {
    const path = await ensureDraft(q);
    const folder = g.folder;
    if (!(await fs!.exists(`grants/${folder}/${path}`))) await mutate((f) => f.writeText(`grants/${folder}/${path}`, ""));
    go({ screen: "draft", folder, draft: path });
  };

  return (
    <section>
      <h3>
        Questions <span className="spacer" />
        <button className="btn small ghost" onClick={() => setAdding(true)}>
          + Add question
        </button>
      </h3>
      {qs.length === 0 && <p className="muted small">No questions yet. Add the application's questions to track word counts and drafts.</p>}
      <div className="stack" style={{ gap: 6 }}>
        {qs.map((q) => {
          const c = q.draft ? counts[q.draft] : undefined;
          const n = q.limitUnit === "characters" ? c?.chars ?? 0 : c?.words ?? 0;
          const sugs = suggestFor(q.title, library, g.fm.client);
          const key = q.number + q.title;
          return (
            <div key={key} className="panel" style={{ padding: "10px 12px" }}>
              <div className="row">
                <span className="muted num">{q.number}.</span>
                <span className="grow" style={{ fontWeight: 550 }}>
                  {q.title}
                </span>
                <WordMeter count={n} limit={q.limit} unit={q.limitUnit} />
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn small" onClick={() => openDraft(q)}>
                  {q.draft && c && (c.words > 0) ? "Open draft" : "Start draft"}
                </button>
                {sugs.length > 0 && (
                  <button className="btn small ghost" onClick={() => setOpenSug(openSug === key ? null : key)}>
                    {sugs.length} from Library {openSug === key ? "▴" : "▾"}
                  </button>
                )}
                <span className="grow" />
                {q.draft && <span className="muted small ellipsis">{q.draft}</span>}
              </div>
              {openSug === key && (
                <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                  {sugs.map((s) => (
                    <div key={s.item.path} className="row small" style={{ padding: "4px 0", borderTop: "1px solid var(--border)" }}>
                      <a href="#" onClick={(e) => { e.preventDefault(); openDrawer({ kind: "library", id: s.item.path }); }} className="grow ellipsis">
                        {s.item.fm.title}
                      </a>
                      <span className="muted">{s.shared ? "Shared" : "Client"} · {s.item.fm.word_count} words</span>
                    </div>
                  ))}
                  <span className="muted small">Open the draft and use "Insert from Library" to copy one in.</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {adding && (
        <AddQuestion
          next={qs.length + 1}
          onClose={() => setAdding(false)}
          onAdd={async (title, limit, unit) => {
            const n = String(qs.length + 1);
            const draft = `drafts/${n.padStart(2, "0")}-${slugify(title, 40)}.md`;
            await update(g.folder, (x) => ({ ...x, body: addQuestionToBody(x.body, { title: `${n}. ${title}`, limit, unit, draft }) }));
            setAdding(false);
          }}
        />
      )}
    </section>
  );
}

function AddQuestion({ next, onClose, onAdd }: { next: number; onClose: () => void; onAdd: (t: string, l: number | null, u: string) => void }) {
  const [title, setTitle] = useState("");
  const [limit, setLimit] = useState("");
  const [unit, setUnit] = useState("words");
  return (
    <Modal
      title={`Question ${next}`}
      onClose={onClose}
      actions={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!title.trim()} onClick={() => onAdd(title.trim(), limit ? parseInt(limit, 10) : null, unit)}>
            Add question
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          Question
          <input className="input" autoFocus value={title} placeholder="Project description" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="row">
          <label className="field grow">
            Limit (optional)
            <input className="input" inputMode="numeric" value={limit} placeholder="500" onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="field">
            &nbsp;
            <select className="select" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="words">words</option>
              <option value="characters">characters</option>
            </select>
          </label>
        </div>
      </div>
    </Modal>
  );
}
