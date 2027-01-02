import { useState } from "react";
import { useStore } from "../../store";
import { InlineText } from "../ui";
import { useTextFile } from "../useTextFile";
import { wordCount } from "../../lib/util";

/** The full text that was sent, kept in its own file so pasted headings can't disturb grant.md. */
export function SubmittedText({ folder }: { folder: string }) {
  const toast = useStore((s) => s.toast);
  const path = `grants/${folder}/submitted.md`;
  const [text, setText] = useState<string | null>(null);
  // Not followed while open, because new text would replace what's being typed. Saving still keeps both versions.
  const file = useTextFile(path, "submitted text", (t) => setText((t ?? "").trim()), false);
  if (text === null) return file.error ? <p className="muted small">{file.error}</p> : null;
  return (
    <section>
      <h3>
        Submitted application <span className="spacer" />
        <span className="muted small" style={{ fontWeight: 400 }}>
          {wordCount(text).toLocaleString("en-US")} words
        </span>
      </h3>
      <InlineText
        multiline
        className="inline submitted-text"
        value={text}
        placeholder="Paste or write the full text you submitted, so you have a record of it. Saved when you click away."
        onSave={async (v) => {
          setText(v);
          file.edit(v ? v + "\n" : "");
          if (await file.flush()) toast("Saved submitted text");
        }}
      />
      <span className="muted small">Saved in grants/{folder}/submitted.md</span>
    </section>
  );
}
