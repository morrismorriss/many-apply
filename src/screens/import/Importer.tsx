import { useEffect, useMemo, useState } from "react";
import { useStore } from "../../store";
import {
  autoMapping,
  buildPreview,
  distinctStatusValues,
  EXTRA,
  guessStatus,
  listImports,
  NOTES,
  readCsv,
  runImport,
  SKIP,
  type ImportLog,
  type Mapping,
} from "../../lib/csvImport";
import { askText } from "../../components/dialogs";
import { DropZone } from "./DropZone";
import { ExportPanel } from "./ExportPanel";
import { ImportDone } from "./ImportDone";
import { MatchColumns } from "./MatchColumns";
import { MatchStatuses } from "./MatchStatuses";
import { PastImports } from "./PastImports";
import { ReviewRows } from "./ReviewRows";
import type { ImportFile } from "./types";

export function Importer() {
  const data = useStore((s) => s.data!);
  const fs = useStore((s) => s.fs!);
  const mutate = useStore((s) => s.mutate);
  const updateSettings = useStore((s) => s.updateSettings);
  const toast = useStore((s) => s.toast);
  const [file, setFile] = useState<ImportFile | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [shown, setShown] = useState(50);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [result, setResult] = useState<ImportLog | null>(null);
  const [logs, setLogs] = useState<ImportLog[]>([]);
  const [busy, setBusy] = useState(false);

  const refreshLogs = () => void listImports(fs).then(setLogs);
  useEffect(refreshLogs, [fs]);

  const load = (name: string, text: string) => {
    const csv = readCsv(text);
    if (!csv.headers.length) {
      toast("That file doesn't look like a CSV with a header row.", "error");
      return;
    }
    // Pick a saved preset whose columns all exist in this file.
    const preset = data.settings.importPresets.find((p) => Object.keys(p.columns).every((h) => csv.headers.includes(h)));
    setFile({ name, csv, lines: csv.rows.map((_, i) => i + 2), total: csv.rows.length });
    setMapping(autoMapping(csv, preset));
    setResult(null);
    setEditing(null);
    setShown(50);
    if (preset) toast(`Using saved mapping "${preset.name}"`);
  };

  const preview = useMemo(() => (file && mapping ? buildPreview(file.csv, mapping, data.grants) : []), [file, mapping, data.grants]);
  const statusValues = useMemo(() => (file && mapping ? distinctStatusValues(file.csv, mapping) : []), [file, mapping]);

  const setCol = (h: string, field: string) => {
    if (!mapping || !file) return;
    const columns = { ...mapping.columns };
    // Each Many Apply field maps from one column only.
    if (field && field !== EXTRA && field !== NOTES) for (const k of Object.keys(columns)) if (columns[k] === field) columns[k] = SKIP;
    columns[h] = field;
    const statuses = { ...mapping.statuses };
    for (const v of distinctStatusValues(file.csv, { columns })) if (!(v in statuses)) statuses[v] = guessStatus(v);
    setMapping({ ...mapping, columns, statuses });
  };

  const removeRow = (i: number) => {
    if (!file) return;
    setFile({ ...file, csv: { ...file.csv, rows: file.csv.rows.filter((_, j) => j !== i) }, lines: file.lines.filter((_, j) => j !== i) });
    setEditing((e) => (e === null || e === i ? null : e > i ? e - 1 : e));
  };

  const editCell = (i: number, header: string, value: string) => {
    if (!file || !mapping) return;
    const rows = file.csv.rows.map((r, j) => (j === i ? { ...r, [header]: value } : r));
    const csv = { ...file.csv, rows };
    setFile({ ...file, csv });
    // A new status word needs a match too.
    const statuses = { ...mapping.statuses };
    let changed = false;
    for (const v of distinctStatusValues(csv, mapping)) if (!(v in statuses)) { statuses[v] = guessStatus(v); changed = true; }
    if (changed) setMapping({ ...mapping, statuses });
  };

  const doImport = async () => {
    if (!file || !mapping) return;
    setBusy(true);
    try {
      const log = await mutate((fs) => runImport(fs, preview, mapping, file.name, file.lines));
      setResult(log);
      refreshLogs();
      const name = await askText("Save this mapping?", {
        message: "Re-importing an updated export from the same tracker will take one click.",
        placeholder: "My Notion tracker",
        okLabel: "Save preset",
      });
      if (name) {
        await updateSettings((s) => ({
          ...s,
          importPresets: [
            ...s.importPresets.filter((p) => p.name !== name),
            { name, columns: mapping.columns, statuses: mapping.statuses, dateOrder: mapping.dateOrder },
          ],
        }));
        toast(`Saved "${name}"`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      {!file && <DropZone load={load} />}

      {result && (
        <ImportDone
          result={result}
          onAnother={() => {
            setFile(null);
            setMapping(null);
            setResult(null);
          }}
        />
      )}

      {file && mapping && !result && (
        <>
          <MatchColumns
            file={file}
            mapping={mapping}
            setMapping={setMapping}
            setCol={setCol}
            onCancel={() => {
              setFile(null);
              setMapping(null);
            }}
          />
          {statusValues.length > 0 && <MatchStatuses values={statusValues} mapping={mapping} setMapping={setMapping} />}
          <ReviewRows
            file={file}
            mapping={mapping}
            setMapping={setMapping}
            preview={preview}
            editing={editing}
            setEditing={setEditing}
            shown={shown}
            setShown={setShown}
            removeRow={removeRow}
            editCell={editCell}
            busy={busy}
            doImport={doImport}
          />
        </>
      )}

      {logs.length > 0 && (
        <PastImports
          logs={logs}
          onUndone={() => {
            refreshLogs();
            setResult(null);
          }}
        />
      )}

      <ExportPanel />
    </div>
  );
}
