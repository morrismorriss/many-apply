import { useMemo, useState } from "react";
import { useLookups, useStore } from "../../store";
import { ClientSelect, Modal } from "../../components/ui";
import { type ParsedCsv } from "../../lib/csvImport";
import {
  DONOR_FIELDS,
  DONOR_SKIP,
  applyDonorImport,
  autoDonorMapping,
  donorDatesAmbiguous,
  planDonorImport,
  saveDonorImportLog,
  undoDonorImportLog,
} from "../../lib/donorImport";
import type { DateOrder } from "../../lib/extract";
import { errorText } from "../../lib/platform";
import { fmtMoney } from "../../lib/util";

export function DonorImportDialog({ csv, initialClient, onClose }: { csv: ParsedCsv & { name: string }; initialClient: string; onClose: () => void }) {
  const donors = useStore((s) => s.data!.donors);
  const clients = useStore((s) => s.data!.clients);
  const { clientName } = useLookups();
  const [client, setClient] = useState(initialClient);
  const currency = useStore((s) => s.data!.settings.currency);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const [mapping, setMapping] = useState(() => autoDonorMapping(csv.headers));
  const [dateOrder, setDateOrder] = useState<DateOrder>("us");
  const [busy, setBusy] = useState(false);
  const clientList = useMemo(() => clients.map((c) => ({ slug: c.slug, name: c.fm.name })), [clients]);
  const plan = useMemo(
    () => planDonorImport(donors, csv.rows, { mapping, dateOrder, client, clients: clientList }),
    [donors, csv, mapping, dateOrder, client, clientList],
  );
  const ambiguous = useMemo(() => donorDatesAmbiguous(csv.rows, mapping), [csv, mapping]);
  const mapped = new Set(Object.values(mapping));
  const hasPerson = mapped.has("name") || mapped.has("email") || mapped.has("first_name") || mapped.has("last_name");

  const run = async () => {
    setBusy(true);
    try {
      const log = await mutate(async (fs) => saveDonorImportLog(fs, await applyDonorImport(fs, plan), { file: csv.name, client, plan }));
      onClose();
      toast(`Imported: ${plan.created} new, ${plan.updated} updated, ${plan.gifts} gift${plan.gifts === 1 ? "" : "s"}. Undo it any time from Import → Past imports.`, "ok", {
        label: "Undo",
        run: async () => {
          await mutate((fs) => undoDonorImportLog(fs, log));
        },
      });
    } catch (e) {
      toast(`Couldn't import: ${errorText(e)}`, "error");
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Import donors from ${csv.name}`}
      width={720}
      onClose={onClose}
      actions={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !hasPerson || plan.entries.length === 0} onClick={() => void run()}>
            Import
          </button>
        </>
      }
    >
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="soft">These donors gave to</span>
        <ClientSelect className="select" style={{ width: "auto", maxWidth: 260 }} value={client} onChange={setClient} />
      </div>
      <p className="soft small" style={{ marginTop: 0 }}>
        One row can be a person, a gift, or both. Rows with the same email (or the same name, if there's no email) are merged, and so are
        donors you already have: they keep one file, and {clientName(client)} is added to who they give to. Details you've already filled in
        are never overwritten. A "Gave to" column, if your file has one, sends each row to the clients it names (separate several with ;).
      </p>
      <div className="table-wrap" style={{ maxHeight: 320, overflow: "auto" }}>
        <table className="table">
          <thead>
            <tr>
              <th>Column in your file</th>
              <th>First row</th>
              <th>Goes to</th>
            </tr>
          </thead>
          <tbody>
            {csv.headers.map((h) => (
              <tr key={h}>
                <td style={{ fontWeight: 550 }}>{h}</td>
                <td className="soft small ellipsis" style={{ maxWidth: 200 }}>{csv.rows.find((r) => r[h]?.trim())?.[h] ?? ""}</td>
                <td>
                  <select className="select" aria-label={`Field for ${h}`} value={mapping[h] ?? DONOR_SKIP} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value })}>
                    <option value={DONOR_SKIP}>Don't import</option>
                    {DONOR_FIELDS.map((f) => (
                      <option key={f.key} value={f.key}>{f.label}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ambiguous && (
        <div className="row small" style={{ marginTop: 10 }}>
          <span className="soft">Dates like 3/4/2026 mean</span>
          <select className="select" value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateOrder)}>
            <option value="us">March 4 (month first)</option>
            <option value="dayfirst">3 April (day first)</option>
          </select>
        </div>
      )}
      <div className="callout small" style={{ marginTop: 12 }}>
        {!hasPerson ? (
          <span className="warn-text">Choose which column has the name or the email.</span>
        ) : (
          <>
            <strong>{plan.created}</strong> new donor{plan.created === 1 ? "" : "s"}, <strong>{plan.updated}</strong> updated,{" "}
            <strong>{plan.gifts}</strong> gift{plan.gifts === 1 ? "" : "s"} logged
            {plan.gifts > 0 && <> ({fmtMoney(plan.giftTotal, currency)})</>}.
            {plan.duplicateGifts > 0 && <> {plan.duplicateGifts} gift{plan.duplicateGifts === 1 ? " is" : "s are"} already logged and will be skipped.</>}
            {plan.skippedRows > 0 && <> {plan.skippedRows} row{plan.skippedRows === 1 ? " has" : "s have"} no name or email and will be skipped.</>}
            {plan.badRows.length > 0 && (
              <div className="warn-text" style={{ marginTop: 4 }}>
                Couldn't read the date or amount on row{plan.badRows.length === 1 ? "" : "s"} {plan.badRows.slice(0, 8).join(", ")}
                {plan.badRows.length > 8 ? "…" : ""}. Those gifts will be skipped.
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
