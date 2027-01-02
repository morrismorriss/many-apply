import { useEffect, useState } from "react";
import { useLookups, useStore } from "../../store";
import { confirmAction } from "../../components/dialogs";
import { Modal } from "../../components/ui";
import { listDonorImports, undoDonorImportLog, type DonorImportLog } from "../../lib/donorImport";
import { errorText } from "../../lib/platform";

export function ImportHistory({ onClose }: { onClose: () => void }) {
  const fs = useStore((s) => s.fs!);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const { clientName } = useLookups();
  const [logs, setLogs] = useState<DonorImportLog[] | null>(null);
  const load = () => void listDonorImports(fs).then(setLogs).catch(() => setLogs([]));
  useEffect(load, [fs]);

  const undo = async (log: DonorImportLog) => {
    const ok = await confirmAction(
      `Undo the import of ${log.file}?`,
      `${log.createdCount} donor${log.createdCount === 1 ? "" : "s"} it added go to trash, and ${log.updatedCount} it updated go back to how they were before it. Changes made to those donors since the import are lost.`,
      { okLabel: "Undo import", danger: true },
    );
    if (!ok) return;
    try {
      await mutate((v) => undoDonorImportLog(v, log));
      toast(`Undid the import of ${log.file}`);
      load();
    } catch (e) {
      toast(`Couldn't undo it: ${errorText(e)}`, "error");
    }
  };

  return (
    <Modal title="Past donor imports" width={620} onClose={onClose} actions={<button className="btn" onClick={onClose}>Done</button>}>
      {logs === null ? (
        <p className="muted">Loading…</p>
      ) : logs.length === 0 ? (
        <p className="muted">No donor imports yet.</p>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 380, overflow: "auto" }}>
          <table className="table">
            <thead>
              <tr><th>When</th><th>File</th><th>For</th><th className="r">Added</th><th className="r">Updated</th><th className="r">Gifts</th><th /></tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{new Date(l.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className="small ellipsis" style={{ maxWidth: 160 }}>{l.file}</td>
                  <td className="small soft">{clientName(l.client)}</td>
                  <td className="r num">{l.createdCount}</td>
                  <td className="r num">{l.updatedCount}</td>
                  <td className="r num">{l.gifts}</td>
                  <td className="r">
                    {l.undone ? <span className="muted small">Undone</span> : <button className="btn small" onClick={() => void undo(l)}>Undo</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ marginBottom: 0 }}>Kept in <code>.manyapply/imports/</code> in your vault.</p>
    </Modal>
  );
}
