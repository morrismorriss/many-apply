import { useState } from "react";
import { useStore } from "../../store";
import { pickFile } from "../../lib/platform";

/** Where a CSV is dropped or picked. */
export function DropZone({ load }: { load: (name: string, text: string) => void }) {
  const toast = useStore((s) => s.toast);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop-zone${over ? " over" : ""}`}
      onDragEnter={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={(e) => {
        // Moving over the zone's own children fires dragleave too.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (!f) return;
        if (!/\.(csv|tsv|txt)$/i.test(f.name)) {
          toast("Drop a .csv file (or .tsv / .txt).", "error");
          return;
        }
        load(f.name, await f.text());
      }}
      onClick={async () => {
        const f = await pickFile(["csv", "tsv", "txt"]);
        if (f) load(f.name, f.text);
      }}
    >
      <div style={{ fontSize: 28 }}>⇪</div>
      <div style={{ fontWeight: 550, color: "var(--text)" }}>Drop a CSV file here, or click to browse</div>
      <div className="small">UTF-8, with or without Excel's byte-order mark. Commas or semicolons.</div>
    </div>
  );
}
