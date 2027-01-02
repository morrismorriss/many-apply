import { type CSSProperties } from "react";
import { useLookups, useStore } from "../../store";
import { askText } from "../dialogs";

export function useAllTags(): string[] {
  const grants = useStore((s) => s.data?.grants);
  return [...new Set((grants ?? []).flatMap((g) => g.fm.tags))].sort();
}

export function ClientSelect({ value, onChange, className = "inline", allowNew = true, style }: {
  value: string;
  style?: CSSProperties;
  onChange: (slug: string) => void;
  className?: string;
  allowNew?: boolean;
}) {
  const clients = useStore((s) => s.data?.clients ?? []);
  const addClient = useStore((s) => s.addClient);
  return (
    <select
      className={className}
      style={style}
      value={value}
      onChange={async (e) => {
        if (e.target.value === "__new") {
          const name = await askText("New client", { placeholder: "Organization or person" });
          if (name?.trim()) onChange(await addClient(name.trim()));
          return;
        }
        onChange(e.target.value);
      }}
    >
      {clients.map((c) => (
        <option key={c.slug} value={c.slug}>
          {c.fm.name}
        </option>
      ))}
      {allowNew && <option value="__new">+ New client…</option>}
    </select>
  );
}

/** Pick one or more clients (you and/or anyone you apply for) as removable chips. At least one is always kept. */
export function ClientMultiSelect({ value, onChange, label = "Add a client", style }: {
  value: string[];
  onChange: (v: string[]) => void;
  label?: string;
  style?: CSSProperties;
}) {
  const clients = useStore((s) => s.data?.clients ?? []);
  const addClient = useStore((s) => s.addClient);
  const { clientName } = useLookups();
  const rest = clients.filter((c) => !value.includes(c.slug));
  return (
    <div className="row wrap" style={{ gap: 6, padding: "2px 0", ...style }}>
      {value.map((c) => (
        <span key={c} className="tag" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          {clientName(c)}
          {value.length > 1 && (
            <button type="button" className="icon-btn" style={{ width: 18, height: 18, fontSize: 12 }} title={`Remove ${clientName(c)}`} onClick={() => onChange(value.filter((x) => x !== c))}>
              ×
            </button>
          )}
        </span>
      ))}
      <select
        className="select inline"
        style={{ width: "auto" }}
        aria-label={label}
        value=""
        onChange={async (e) => {
          const v = e.target.value;
          if (v === "__new") {
            const name = await askText("New client", { placeholder: "Organization or person" });
            if (name?.trim()) {
              const slug = await addClient(name.trim());
              if (!value.includes(slug)) onChange([...value, slug]);
            }
          } else if (v) onChange([...value, v]);
        }}
      >
        <option value="">+ Add…</option>
        {rest.map((c) => <option key={c.slug} value={c.slug}>{c.fm.name}</option>)}
        <option value="__new">+ New client…</option>
      </select>
    </div>
  );
}

export function FunderSelect({ value, onChange, className = "inline" }: { value: string; onChange: (slug: string, name: string) => void; className?: string }) {
  const funders = useStore((s) => s.data?.funders ?? []);
  const mutate = useStore((s) => s.mutate);
  return (
    <select
      className={className}
      value={value}
      onChange={async (e) => {
        if (e.target.value === "__new") {
          const name = await askText("New funder", { placeholder: "Funder name" });
          if (!name?.trim()) return;
          const { ensureFunder } = await import("../../lib/vault");
          const r = await mutate((fs) => ensureFunder(fs, name.trim()));
          onChange(r.slug, name.trim());
          return;
        }
        const f = funders.find((x) => x.slug === e.target.value);
        onChange(e.target.value, f?.fm.name ?? "");
      }}
    >
      <option value="">No funder</option>
      {value && !funders.some((f) => f.slug === value) && <option value={value}>{value}</option>}
      {funders.map((f) => (
        <option key={f.slug} value={f.slug}>
          {f.fm.name}
        </option>
      ))}
      <option value="__new">+ New funder…</option>
    </select>
  );
}
