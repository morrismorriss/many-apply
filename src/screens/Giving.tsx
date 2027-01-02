import { useMemo, useState } from "react";
import { useLookups, useStore } from "../store";
import { askText } from "../components/dialogs";
import { MenuButton } from "../components/ui";
import { readCsv, type ParsedCsv } from "../lib/csvImport";
import { pickFile } from "../lib/platform";
import { DONOR_STAGES, DONOR_STAGE_LABEL, donorsFor, giftsFor, looksLapsed, summarize, writeDonor, type DonorStage } from "../lib/donors";
import { ME } from "../lib/model";
import { fmtDate, fmtMoney, todayISO } from "../lib/util";
import { DonorImportDialog } from "./giving/DonorImportDialog";
import { DonorExportDialog } from "./giving/DonorExportDialog";
import { ImportHistory } from "./giving/ImportHistory";

const STAGE_SHADE: Record<DonorStage, string> = {
  prospect: "var(--st-researching)",
  "first-time": "var(--st-planning)",
  active: "var(--st-submitted)",
  major: "var(--st-awarded)",
  lapsed: "var(--st-withdrawn)",
};

export function StagePill({ stage }: { stage: DonorStage }) {
  return (
    <span className="pill" style={{ ["--c" as string]: STAGE_SHADE[stage] }}>
      {DONOR_STAGE_LABEL[stage]}
    </span>
  );
}

type Sort = "name" | "lifetime" | "last" | "followup";

export function Giving() {
  const allDonors = useStore((s) => s.data!.donors);
  const clientFilter = useStore((s) => s.clientFilter);
  const clients = useStore((s) => s.data!.clients);
  const { clientName } = useLookups();
  const donors = useMemo(() => donorsFor(allDonors, clientFilter), [allDonors, clientFilter]);
  const showGaveTo = !clientFilter && clients.length > 1;
  const currency = useStore((s) => s.data!.settings.currency);
  const open = useStore((s) => s.openDrawer);
  const addDonor = useStore((s) => s.addDonor);
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<"" | DonorStage | "followup" | "unthanked">("");
  const [sort, setSort] = useState<Sort>("followup");
  const toast = useStore((s) => s.toast);
  const [csv, setCsv] = useState<(ParsedCsv & { name: string }) | null>(null);
  const [exporting, setExporting] = useState(false);
  const [history, setHistory] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const mutate = useStore((s) => s.mutate);
  const today = todayISO();
  const year = new Date().getFullYear();

  // With a client chosen in the sidebar, totals count only gifts to that client.
  const rows = useMemo(() => donors.map((d) => ({ d, s: summarize(d, year, clientFilter) })), [donors, year, clientFilter]);

  const totals = useMemo(() => {
    const giftsThisYear = rows.flatMap((r) => giftsFor(r.d, clientFilter).filter((g) => g.date.startsWith(String(year))));
    const raised = giftsThisYear.reduce((s, g) => s + g.amount, 0);
    const givers = rows.filter((r) => r.s.thisYear > 0).length;
    return {
      raised,
      givers,
      avg: giftsThisYear.length ? raised / giftsThisYear.length : null,
      due: rows.filter((r) => r.d.fm.next_followup && r.d.fm.next_followup <= today).length,
      unthanked: rows.reduce((n, r) => n + r.s.unthanked, 0),
    };
  }, [rows, year, today, clientFilter]);

  const shown = rows
    .filter(({ d, s }) => {
      if (stage === "followup") return !!d.fm.next_followup && d.fm.next_followup <= today;
      if (stage === "unthanked") return s.unthanked > 0;
      if (stage && d.fm.stage !== stage) return false;
      if (!q.trim()) return true;
      const hay = [d.fm.name, d.fm.email, d.fm.organization, d.fm.tags.join(" "), d.fm.next_step].join(" ").toLowerCase();
      return hay.includes(q.trim().toLowerCase());
    })
    .sort((a, b) => {
      if (sort === "lifetime") return b.s.lifetime - a.s.lifetime;
      if (sort === "last") return (b.s.lastGift?.date ?? "").localeCompare(a.s.lastGift?.date ?? "");
      if (sort === "followup") {
        const fa = a.d.fm.next_followup || "9999";
        const fb = b.d.fm.next_followup || "9999";
        return fa.localeCompare(fb) || a.d.fm.name.localeCompare(b.d.fm.name);
      }
      return a.d.fm.name.localeCompare(b.d.fm.name);
    });

  // Bulk "thanked": marks every unthanked gift (to the sidebar's client, if one is chosen) from the selected donors.
  const selected = shown.filter(({ d }) => picked.has(d.slug)).map(({ d }) => d);
  const toThank = selected.reduce((n, d) => n + giftsFor(d, clientFilter).filter((g) => !g.acknowledged).length, 0);
  const markThanked = async () => {
    const before = selected.map((d) => structuredClone(d));
    const marking = new Set(selected.flatMap((d) => giftsFor(d, clientFilter).filter((g) => !g.acknowledged)));
    const n = marking.size;
    await mutate(async (fs) => {
      for (const d of selected) await writeDonor(fs, { ...d, fm: { ...d.fm, gifts: d.fm.gifts.map((g) => (marking.has(g) ? { ...g, acknowledged: true } : g)) } });
    });
    setPicked(new Set());
    toast(`Marked ${n} gift${n === 1 ? "" : "s"} thanked`, "ok", {
      label: "Undo",
      run: async () => {
        await mutate(async (fs) => {
          for (const d of before) await writeDonor(fs, d);
        });
      },
    });
  };

  const add = async () => {
    const name = await askText("New donor", { placeholder: "Full name" });
    if (name?.trim()) open({ kind: "donor", id: await addDonor(name.trim(), clientFilter || ME) });
  };

  const importCsv = async () => {
    const f = await pickFile(["csv", "tsv", "txt"]);
    if (!f) return;
    const parsed = readCsv(f.text);
    if (!parsed.headers.length || !parsed.rows.length) {
      toast("That file has no rows to import.", "warn");
      return;
    }
    setCsv({ ...parsed, name: f.name });
  };

  return (
    <div className="page wide">
      {exporting && <DonorExportDialog initialClient={clientFilter} onClose={() => setExporting(false)} />}
      {csv && <DonorImportDialog csv={csv} initialClient={clientFilter || ME} onClose={() => setCsv(null)} />}
      {history && <ImportHistory onClose={() => setHistory(false)} />}
      <div className="page-head">
        <div>
          <h1>Individual Giving</h1>
          <div className="sub">The people who give to your work: gifts, thank-yous and the next follow-up.</div>
        </div>
        <span className="spacer" />
        <button className="btn" disabled={allDonors.length === 0} onClick={() => setExporting(true)} title="Save donors or gifts as a spreadsheet">
          Export CSV…
        </button>
        <MenuButton
          label="Import ▾"
          className="btn"
          items={[
            { label: "Import a CSV…", run: () => void importCsv() },
            { label: "Past imports and undo…", run: () => setHistory(true) },
          ]}
        />
        <button className="btn primary" onClick={add}>
          + New donor
        </button>
      </div>

      <div className="stats">
        <Stat v={fmtMoney(totals.raised, currency, true)} k={`Raised in ${year}`} />
        <Stat v={String(totals.givers)} k={`Donors in ${year}`} />
        <Stat v={totals.avg === null ? "—" : fmtMoney(Math.round(totals.avg), currency, true)} k="Average gift" />
        <Stat v={String(totals.due)} k="Follow-ups due" onClick={() => setStage("followup")} />
        <Stat v={String(totals.unthanked)} k="Gifts to thank" onClick={() => setStage("unthanked")} />
      </div>

      {donors.length === 0 ? (
        <div className="panel" style={{ textAlign: "center", padding: 40 }}>
          <h2>{clientFilter ? `No donors for ${clientName(clientFilter)} yet` : "No donors yet"}</h2>
          <p className="soft">Add the people who've supported you, log their gifts, and set a date to check in again.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn primary" onClick={add}>+ Add your first donor</button>
            <button className="btn" onClick={() => void importCsv()}>Import a CSV…</button>
          </div>
          <p className="muted small" style={{ marginTop: 16 }}>Each donor is a file in donors/ in your vault.</p>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <input className="input" style={{ width: 240 }} placeholder="Search name, email, tag…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="select" value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}>
              <option value="">All donors</option>
              {DONOR_STAGES.map((s) => <option key={s} value={s}>{DONOR_STAGE_LABEL[s]}</option>)}
              <option value="followup">Follow-up due</option>
              <option value="unthanked">Not yet thanked</option>
            </select>
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="followup">Sort: next follow-up</option>
              <option value="name">Sort: name</option>
              <option value="lifetime">Sort: lifetime giving</option>
              <option value="last">Sort: most recent gift</option>
            </select>
            <span className="muted small">{shown.length} of {donors.length}</span>
            {selected.length > 0 && (
              <>
                <span className="grow" />
                <span className="small soft">{selected.length} selected</span>
                <button
                  className="btn small primary"
                  disabled={toThank === 0}
                  title={toThank ? `Marks ${toThank} gift${toThank === 1 ? "" : "s"} as thanked` : "Every gift from these donors is already marked thanked"}
                  onClick={() => void markThanked()}
                >
                  Mark thanked{toThank ? ` (${toThank})` : ""}
                </button>
                <button className="btn small ghost" onClick={() => setPicked(new Set())}>Clear</button>
              </>
            )}
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 28 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={shown.length > 0 && shown.every(({ d }) => picked.has(d.slug))}
                      onChange={(e) => setPicked(e.target.checked ? new Set(shown.map(({ d }) => d.slug)) : new Set())}
                    />
                  </th>
                  <th>Name</th>
                  {showGaveTo && <th>Gave to</th>}
                  <th>Stage</th>
                  <th className="r">This year</th>
                  <th className="r">Lifetime</th>
                  <th>Last gift</th>
                  <th>Next follow-up</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ d, s }) => {
                  const due = d.fm.next_followup && d.fm.next_followup <= today;
                  return (
                    <tr key={d.slug} className="click" onClick={() => open({ kind: "donor", id: d.slug })}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${d.fm.name}`}
                          checked={picked.has(d.slug)}
                          onChange={(e) => {
                            const next = new Set(picked);
                            if (e.target.checked) next.add(d.slug);
                            else next.delete(d.slug);
                            setPicked(next);
                          }}
                        />
                      </td>
                      <td>
                        <div style={{ fontWeight: 550 }}>{d.fm.name}</div>
                        {(d.fm.organization || d.fm.email) && <div className="muted small">{d.fm.organization || d.fm.email}</div>}
                      </td>
                      {showGaveTo && <td className="soft small">{d.fm.gave_to.map(clientName).join(", ")}</td>}
                      <td>
                        <StagePill stage={d.fm.stage} />
                        {d.fm.stage !== "lapsed" && looksLapsed(d, today) && <span className="muted small"> · no gift in 18 mo</span>}
                      </td>
                      <td className="r num">{s.thisYear ? fmtMoney(s.thisYear, currency) : <span className="muted">—</span>}</td>
                      <td className="r num">{s.lifetime ? fmtMoney(s.lifetime, currency) : <span className="muted">—</span>}</td>
                      <td className="small">
                        {s.lastGift ? (
                          <>
                            {fmtMoney(s.lastGift.amount, currency)} · {fmtDate(s.lastGift.date, { year: true })}
                            {s.unthanked > 0 && <span className="warn-text"> · thank</span>}
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="small">
                        {d.fm.next_followup ? (
                          <span className={due ? "danger-text" : ""}>
                            {fmtDate(d.fm.next_followup, { year: true })}
                            {d.fm.next_step && <span className="soft"> · {d.fm.next_step}</span>}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ v, k, onClick }: { v: string; k: string; onClick?: () => void }) {
  return (
    <div className="stat" onClick={onClick} style={onClick ? { cursor: "pointer" } : undefined}>
      <div className="v">{v}</div>
      <div className="k">{k}</div>
    </div>
  );
}
