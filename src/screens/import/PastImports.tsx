import { useStore } from "../../store";
import { confirmAction } from "../../components/dialogs";
import { undoImport, type ImportLog } from "../../lib/csvImport";
import { fmtDate } from "../../lib/util";

/** Recent imports. The latest one can be undone. */
export function PastImports({ logs, onUndone }: { logs: ImportLog[]; onUndone: () => void }) {
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  return (
    <div className="panel">
      <h2>Past imports</h2>
      <div style={{ overflowX: "auto" }}>
        <table className="table small">
          <tbody>
            {logs.slice(0, 8).map((l, i) => (
              <tr key={l.id}>
                <td>{l.file}</td>
                <td className="muted">{fmtDate(l.date, { year: true })}</td>
                <td>{l.created.length} created{l.merged.length ? `, ${l.merged.length} merged` : ""}</td>
                <td className="r">
                  {i === 0 && (
                    <button
                      className="btn small"
                      onClick={async () => {
                        if (!(await confirmAction("Undo this import?", `The ${l.created.length} applications it created go to the trash, and merged ones get their old text back.`, { okLabel: "Undo import" }))) return;
                        await mutate((fs) => undoImport(fs, l));
                        onUndone();
                        toast("Import undone");
                      }}
                    >
                      Undo
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
