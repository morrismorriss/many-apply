import { useId, useRef, useState } from "react";
import { typedNumber } from "../../lib/util";

/** State that starts as `value` and goes back to it whenever `key` (the value itself, by default) changes. */
export function useSynced<T>(value: T, key: unknown = value) {
  const [state, setState] = useState(value);
  const [lastKey, setLastKey] = useState(key);
  if (!Object.is(key, lastKey)) {
    setLastKey(key);
    setState(value);
  }
  return [state, setState] as const;
}

export function InlineText({ value, onSave, placeholder, multiline, type = "text", className = "inline" }: {
  value: string;
  onSave: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  type?: string;
  className?: string;
}) {
  const [v, setV] = useSynced(value);
  const cancelled = useRef(false);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (v !== value) onSave(v.trim());
  };
  const cancel = (el: HTMLInputElement | HTMLTextAreaElement) => {
    cancelled.current = true;
    setV(value);
    el.blur();
  };
  if (multiline)
    return (
      <textarea
        className={className}
        value={v}
        placeholder={placeholder}
        rows={3}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            cancel(e.currentTarget);
          }
        }}
      />
    );
  return (
    <input
      className={className}
      type={type}
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          cancel(e.currentTarget);
        }
      }}
    />
  );
}

export function InlineNumber({ value, onSave, placeholder, prefix }: {
  value: number | null;
  onSave: (v: number | null) => void;
  placeholder?: string;
  prefix?: string;
}) {
  const fmt = (n: number | null) => (n === null ? "" : n.toLocaleString("en-US"));
  const [v, setV] = useSynced(fmt(value), value);
  return (
    <div className="row" style={{ gap: 0, width: "100%" }}>
      {prefix && v && <span className="muted" style={{ paddingLeft: 8 }}>{prefix}</span>}
      <input
        className="inline num"
        value={v}
        inputMode="decimal"
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          // Untouched, or not a number: put back what was there.
          const next = v === fmt(value) ? value : typedNumber(v);
          if (next !== undefined && next !== value) onSave(next);
          setV(fmt(next === undefined ? value : next));
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </div>
  );
}

export function InlineDate({ value, onSave, label }: { value: string; onSave: (v: string) => void; label?: string }) {
  const [v, setV] = useSynced(value || "");
  const cancelled = useRef(false);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const next = v || "";
    if (next !== (value || "")) onSave(next);
  };
  return (
    <span className="inline-date">
      <input
        className="inline"
        type="date"
        value={v}
        aria-label={label}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            e.stopPropagation();
            cancelled.current = true;
            setV(value || "");
            (e.target as HTMLInputElement).blur();
          }
        }}
        style={{ color: v ? undefined : "var(--muted)" }}
      />
      {v && (
        <button
          type="button"
          className="icon-btn"
          title="Clear date"
          aria-label="Clear date"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setV("");
            if (value) onSave("");
          }}
        >
          ×
        </button>
      )}
    </span>
  );
}

export function InlineSelect<T extends string>({ value, options, onSave, labels }: {
  value: T;
  options: readonly T[];
  onSave: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <select className="inline" value={value} onChange={(e) => onSave(e.target.value as T)}>
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </select>
  );
}

export function TagInput({ value, onSave, suggestions = [] }: { value: string[]; onSave: (v: string[]) => void; suggestions?: string[] }) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const add = () => {
    const parts = draft.split(/[,;]/).map((t) => t.trim().toLowerCase().replace(/\s+/g, "-")).filter(Boolean);
    if (parts.length) onSave([...new Set([...value, ...parts])]);
    setDraft("");
  };
  return (
    <div className="row wrap" style={{ gap: 4, padding: "2px 4px", width: "100%" }}>
      {value.map((t) => (
        <span key={t} className="tag">
          {t}{" "}
          <button className="icon-btn" style={{ width: 14, height: 14, fontSize: 11 }} onClick={() => onSave(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
            ×
          </button>
        </span>
      ))}
      <input
        className="inline"
        style={{ width: 110, flex: 1, minHeight: 26 }}
        list={id}
        value={draft}
        placeholder={value.length ? "" : "Add tags"}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && value.length) onSave(value.slice(0, -1));
        }}
      />
      <datalist id={id}>
        {suggestions.filter((s) => !value.includes(s)).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}
