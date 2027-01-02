import { useState } from "react";
import { IMPORT_FIELDS, starterTemplateCsv } from "../../lib/csvImport";
import { saveFile } from "../../lib/platform";

export function Guide() {
  const [showFields, setShowFields] = useState(false);
  return (
    <div className="panel guide">
      <h2>How to import</h2>
      <ol>
        <li>
          <b>Export your tracker as a CSV.</b>
          <span className="soft small">
            <b style={{ display: "inline" }}>Notion:</b> ••• menu → Export → Markdown & CSV, then unzip and use the .csv.
            <br />
            <b style={{ display: "inline" }}>Google Sheets:</b> File → Download → Comma-separated values (.csv).
            <br />
            <b style={{ display: "inline" }}>Excel:</b> File → Save As → CSV UTF-8.
            <br />
            <b style={{ display: "inline" }}>Airtable:</b> view menu (▾ next to the view name) → Download CSV.
          </span>
        </li>
        <li>
          <b>Check your columns.</b>
          <span className="soft small">
            You need a title column. Everything else is optional.{" "}
            <a href="#" onClick={(e) => { e.preventDefault(); void saveFile("many-apply-template.csv", starterTemplateCsv(), "text/csv"); }}>
              Download the starter template
            </a>{" "}
            to see the ideal format, or to start fresh in a spreadsheet.
          </span>
        </li>
        <li>
          <b>Match columns to fields.</b>
          <span className="soft small">
            Each of your columns gets a dropdown. Common names are matched for you.{" "}
            <a href="#" onClick={(e) => { e.preventDefault(); setShowFields(!showFields); }}>
              {showFields ? "Hide" : "Show"} the field reference
            </a>
          </span>
        </li>
        <li>
          <b>Match your status words.</b>
          <span className="soft small">
            Your labels (like "In progress", "Sent", "Won", "Rejected") get matched to Many Apply's seven statuses. Blank means Researching.
          </span>
        </li>
        <li>
          <b>Preview, then import.</b>
          <span className="soft small">Nothing is written until you confirm. Imports can be undone.</span>
        </li>
      </ol>
      {showFields && (
        <table className="table small" style={{ marginTop: 8 }}>
          <thead>
            <tr><th>Field</th><th>Accepts</th><th>Example</th></tr>
          </thead>
          <tbody>
            {IMPORT_FIELDS.map((f) => (
              <tr key={f.key}>
                <td>
                  <code>{f.key}</code>
                  {f.required && <span className="danger-text"> *</span>}
                  <div className="muted">{f.meaning}</div>
                </td>
                <td className="soft">{f.formats}</td>
                <td className="soft">{f.example}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
