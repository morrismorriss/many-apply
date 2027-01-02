import { guessStatus, type Mapping } from "../../lib/csvImport";
import { STATUSES, STATUS_LABEL, type Status } from "../../lib/model";

/** Choose which status each status word in the file means. */
export function MatchStatuses({ values, mapping, setMapping }: { values: string[]; mapping: Mapping; setMapping: (m: Mapping) => void }) {
  return (
    <div className="panel">
      <h2>Match status words</h2>
      <table className="table">
        <tbody>
          {values.map((v) => (
            <tr key={v}>
              <td>{v || <i className="muted">(blank)</i>}</td>
              <td style={{ width: 240 }}>
                <select
                  className="select"
                  value={mapping.statuses[v] ?? guessStatus(v)}
                  onChange={(e) => setMapping({ ...mapping, statuses: { ...mapping.statuses, [v]: e.target.value as Status } })}
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
