import { useEffect, useState } from "react";
import { useStore } from "../../store";
import { type Grant } from "../../lib/model";
import { budgetTotals, parseBudgetCsv } from "../../lib/budget";
import { fmtMoney } from "../../lib/util";

export function BudgetSummary({ g }: { g: Grant }) {
  const fs = useStore((s) => s.fs);
  const go = useStore((s) => s.go);
  const [totals, setTotals] = useState<ReturnType<typeof budgetTotals> | null>(null);
  useEffect(() => {
    if (!fs) return;
    let live = true;
    fs.readText(`grants/${g.folder}/budget.csv`)
      .then((t) => live && setTotals(budgetTotals(parseBudgetCsv(t))))
      .catch(() => live && setTotals(null));
    return () => {
      live = false;
    };
  }, [fs, g.folder, g.lastEdited]);
  const req = g.fm.amount_requested;
  const max = g.fm.max_award;
  const c = g.fm.currency;
  return (
    <section>
      <h3>
        Budget <span className="spacer" />
        <button className="btn small" onClick={() => go({ screen: "budget", folder: g.folder })}>
          {totals ? "Open budget" : "Build budget"}
        </button>
      </h3>
      {totals ? (
        <div className="totals small">
          <span className="soft">Total expenses</span>
          <span className="num">{fmtMoney(totals.expenses, c)}</span>
          <span className="soft">Total income</span>
          <span className="num">{fmtMoney(totals.income, c)}</span>
          <span className="soft">Gap</span>
          <span className="num">{fmtMoney(totals.gap, c)}</span>
          <span className="soft">Requested</span>
          <span className="num">{fmtMoney(req, c)}</span>
          <span className="soft">Funder's max</span>
          <span className="num">{fmtMoney(max, c)}</span>
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>No budget yet.</p>
      )}
      {req !== null && max !== null && req > max && (
        <div className="callout warn small" style={{ marginTop: 8 }}>
          The request ({fmtMoney(req, c)}) is over the funder's max ({fmtMoney(max, c)}).
        </div>
      )}
    </section>
  );
}
