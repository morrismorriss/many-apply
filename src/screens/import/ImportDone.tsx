import { useStore } from "../../store";
import type { ImportLog } from "../../lib/csvImport";

/** What an import did, shown once it has finished. */
export function ImportDone({ result, onAnother }: { result: ImportLog; onAnother: () => void }) {
  const go = useStore((s) => s.go);
  return (
    <div className="panel">
      <h2>Done</h2>
      <p>
        <b>{result.created.length} imported</b>
        {result.merged.length ? `, ${result.merged.length} merged` : ""}, {result.skipped.length} skipped.
        {result.createdFunders.length ? ` ${result.createdFunders.length} new funders.` : ""}
        {result.createdClients.length ? ` ${result.createdClients.length} new clients.` : ""}
      </p>
      {result.skipped.length > 0 && (
        <details>
          <summary className="small">Skipped rows</summary>
          <ul className="small">
            {result.skipped.map((s) => (
              <li key={s.row}>
                Row {s.row}: {s.title || <i>untitled</i>} ({s.reason})
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={() => go({ screen: "pipeline" })}>View Pipeline</button>
        <button className="btn" onClick={onAnother}>Import another file</button>
      </div>
    </div>
  );
}
