import type { ParsedCsv } from "../../lib/csvImport";

/**
 * The file being imported. `lines` holds each remaining row's original spreadsheet row number, so
 * labels stay meaningful after rows are removed.
 */
export interface ImportFile {
  name: string;
  csv: ParsedCsv;
  lines: number[];
  total: number;
}
