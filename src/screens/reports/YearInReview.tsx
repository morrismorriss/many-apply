import { useState } from "react";
import { useLookups, useStore } from "../../store";
import { grantYear } from "../../lib/stats";
import { donorsFor } from "../../lib/donors";
import { copyToClipboard } from "../../lib/platform";
import { yearReview, yearReviewText } from "../../lib/reportStats";
import { type Grant } from "../../lib/model";
import { fmtMinutes, fmtMoney } from "../../lib/util";
import { ReportPanel, Big } from "./ReportPanel";

export function YearInReview({ grants, client }: { grants: Grant[]; client: string }) {
  const donors = donorsFor(useStore((s) => s.data!.donors), client);
  const currency = useStore((s) => s.data!.settings.currency);
  const toast = useStore((s) => s.toast);
  const { funderName, clientName } = useLookups();
  const thisYear = new Date().getFullYear();
  const years = [...new Set([thisYear, ...grants.map(grantYear).filter((y): y is number => !!y)])].sort((a, b) => b - a);
  const [year, setYear] = useState(thisYear);
  const r = yearReview(grants, donors, year, client);
  const m = (n: number) => fmtMoney(n, currency, true);
  const who = client ? clientName(client) : "All clients";
  return (
    <ReportPanel
      id="year"
      wide
      title={<>Year in review <span className="muted small" style={{ fontWeight: 400 }}>· {who}</span></>}
      actions={
        <>
          <select className="select" aria-label="Year" style={{ width: "auto" }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button
            className="btn small ghost"
            title="Copy a short summary, for a board report or newsletter"
            onClick={async () => {
              await copyToClipboard(yearReviewText(r, who, funderName, currency));
              toast("Copied the summary");
            }}
          >
            Copy summary
          </button>
        </>
      }
    >
      <div className="stats" style={{ marginBottom: 12 }}>
        <Big v={String(r.submitted)} k={`Sent in ${year}`} />
        <Big v={m(r.requested)} k="Requested" />
        <Big v={`${r.awarded} · ${m(r.awardedTotal)}`} k="Awarded" />
        <Big v={r.winRate === null ? "—" : `${Math.round(r.winRate * 100)}%`} k={`Win rate (${r.awarded + r.declined} decided)`} />
        <Big v={String(r.pending)} k="Still waiting" />
      </div>
      <div className="grid cols-3" style={{ gap: 16 }}>
        <div>
          <h3 className="small soft">Top funders</h3>
          {r.topFunders.length ? (
            <table className="table"><tbody>
              {r.topFunders.map((t) => <tr key={t.slug}><td>{funderName(t.slug)}</td><td className="r num">{fmtMoney(t.amount, currency)}</td></tr>)}
            </tbody></table>
          ) : <p className="muted small">No awards decided in {year}.</p>}
        </div>
        <div>
          <h3 className="small soft">New funders applied to</h3>
          {r.newFunders.length ? <p className="small" style={{ margin: 0 }}>{r.newFunders.map(funderName).join(", ")}</p> : <p className="muted small">None.</p>}
        </div>
        <div>
          <h3 className="small soft">Also</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>{r.minutes ? `${fmtMinutes(r.minutes)} logged on applications` : "No time logged"}</li>
            <li>{r.reportsDue} funder report{r.reportsDue === 1 ? "" : "s"} due</li>
            <li>
              {r.gifts.count ? `${fmtMoney(r.gifts.total, currency)} in individual gifts from ${r.gifts.donors} donor${r.gifts.donors === 1 ? "" : "s"}` : "No individual gifts logged"}
            </li>
          </ul>
        </div>
      </div>
    </ReportPanel>
  );
}
