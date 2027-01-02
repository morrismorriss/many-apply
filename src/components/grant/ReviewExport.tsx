import { useState } from "react";
import { useStore } from "../../store";
import { ME, type Grant } from "../../lib/model";
import { parseQuestions, readDraft } from "../../lib/vault";
import { budgetTotals, parseBudgetCsv } from "../../lib/budget";
import { errorText, saveFile } from "../../lib/platform";
import { buildReviewDocx, reviewFileName } from "../../lib/reviewExport";

export function ReviewExport({ g }: { g: Grant }) {
  const fs = useStore((s) => s.fs);
  const data = useStore((s) => s.data);
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState(false);
  if (!fs || !data) return null;
  const run = async () => {
    setBusy(true);
    try {
      const questions = await Promise.all(
        parseQuestions(g.body).map(async (q) => ({ ...q, text: q.draft ? await readDraft(fs, g.folder, q.draft) : "" })),
      );
      let budget: ReturnType<typeof budgetTotals> | null = null;
      try {
        budget = budgetTotals(parseBudgetCsv(await fs.readText(`grants/${g.folder}/budget.csv`)));
      } catch {
        budget = null;
      }
      const bytes = await buildReviewDocx({
        grant: g,
        clientName: g.fm.client === ME ? "" : data.clients.find((c) => c.slug === g.fm.client)?.fm.name ?? g.fm.client,
        funderName: data.funders.find((f) => f.slug === g.fm.funder)?.fm.name ?? g.fm.funder,
        questions,
        samples: g.fm.work_samples.map((p) => data.samples.find((s) => s.path === p)).filter((s) => s !== undefined),
        budget,
      });
      const saved = await saveFile(reviewFileName(g), bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      if (saved) toast("Saved for review. Send it to your client to comment on or edit with tracked changes.");
    } catch (e) {
      toast(`Couldn't export: ${errorText(e)}`, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className="btn small" disabled={busy} title="Every question and draft in one Word document, to send a client for comments" onClick={() => void run()}>
      {busy ? "Exporting…" : "Export for review"}
    </button>
  );
}
