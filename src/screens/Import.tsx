import { Guide } from "./import/Guide";
import { Importer } from "./import/Importer";

export function ImportScreen() {
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="sub">Bring your history from Notion, Google Sheets, Excel or Airtable, so Reports have something to show.</div>
      <div className="import">
        <Guide />
        <Importer />
      </div>
    </div>
  );
}
