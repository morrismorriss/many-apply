import { useState } from "react";
import { Bar } from "react-chartjs-2";
import { useLookups, useStore } from "../../store";
import { donorsFor } from "../../lib/donors";
import { givingReport } from "../../lib/reportStats";
import { cssVar, dataColor, themeChartOptions } from "../../lib/charts";
import { fmtMoney } from "../../lib/util";
import { ReportPanel, Big } from "./ReportPanel";

export function GivingPanel({ client }: { client: string }) {
  const { clientName } = useLookups();
  const donors = donorsFor(useStore((s) => s.data!.donors), client);
  const currency = useStore((s) => s.data!.settings.currency);
  const dataColors = useStore((s) => s.data!.settings.dataColors);
  const open = useStore((s) => s.openDrawer);
  const go = useStore((s) => s.go);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const r = givingReport(donors, year, undefined, client);
  const opts = themeChartOptions();
  const years = [...new Set([thisYear, ...donors.flatMap((d) => d.fm.gifts.map((g) => Number(g.date.slice(0, 4))).filter(Boolean))])].sort((a, b) => b - a);
  return (
    <ReportPanel
      id="giving"
      wide
      title={<>Individual giving <span className="muted small" style={{ fontWeight: 400 }}>· {client ? clientName(client) : "All clients"}</span></>}
      actions={
        <select className="select" aria-label="Year" style={{ width: "auto" }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      }
    >
      {donors.length === 0 ? (
        <p className="muted">
          {client ? `No donors for ${clientName(client)} yet.` : "No donors yet."} <a href="#" onClick={(e) => { e.preventDefault(); go({ screen: "giving" }); }}>Add or import donors →</a>
        </p>
      ) : (
        <>
          <div className="stats" style={{ marginBottom: 12 }}>
            <Big v={fmtMoney(r.total, currency, true)} k={`Raised in ${year}`} />
            <Big v={String(r.donors)} k={`Donors (${r.newDonors} new, ${r.returningDonors} returning)`} />
            <Big v={r.retention === null ? "—" : `${Math.round(r.retention * 100)}%`} k={`Kept from ${year - 1}`} />
            <Big v={r.averageGift === null ? "—" : fmtMoney(Math.round(r.averageGift), currency, true)} k="Average gift" />
            <Big v={String(r.unthanked.count)} k="Gifts not yet thanked" onClick={() => go({ screen: "giving" })} />
          </div>
          <div className="grid cols-3" style={{ gap: 16 }}>
            <div>
              <h3 className="small soft">Last five years</h3>
              <div className="chart-box" style={{ height: 180 }}>
                <Bar
                  data={{
                    labels: r.byYear.map((y) => String(y.year)),
                    datasets: [{ label: "Raised", data: r.byYear.map((y) => y.total), backgroundColor: dataColor("st-awarded", dataColors), borderRadius: 4, maxBarThickness: 28 }],
                  }}
                  options={{ ...opts, plugins: { legend: { display: false } }, scales: { ...opts.scales, y: { ...opts.scales.y, ticks: { color: cssVar("--muted"), callback: (v: string | number) => fmtMoney(Number(v), currency, true) } } } }}
                />
              </div>
            </div>
            <div>
              <h3 className="small soft">Top donors in {year}</h3>
              {r.topDonors.length ? (
                <table className="table"><tbody>
                  {r.topDonors.map((d) => (
                    <tr key={d.slug} className="click" onClick={() => open({ kind: "donor", id: d.slug })}>
                      <td>{d.name}</td><td className="r num">{fmtMoney(d.total, currency)}</td>
                    </tr>
                  ))}
                </tbody></table>
              ) : <p className="muted small">No gifts in {year}.</p>}
            </div>
            <div>
              <h3 className="small soft">How they gave</h3>
              {r.byMethod.length ? (
                <table className="table"><tbody>
                  {r.byMethod.map((x) => <tr key={x.method}><td>{x.method}</td><td className="r num muted">{x.count}</td><td className="r num">{fmtMoney(x.total, currency)}</td></tr>)}
                </tbody></table>
              ) : <p className="muted small">—</p>}
              {r.lapsed > 0 && <p className="small warn-text" style={{ marginTop: 8 }}>{r.lapsed} donor{r.lapsed === 1 ? " hasn't" : "s haven't"} given in 18 months.</p>}
            </div>
          </div>
        </>
      )}
    </ReportPanel>
  );
}
