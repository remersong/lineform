// Blocks for guests (ADR-047): asking someone's name, and asking what gets them in. Inline styles (see index.ts); they take the app's
// text color and --lineform-accent.
import { lineform } from "@lineform/sdk";
import { useGuest } from "@lineform/sdk/react";
import { useId, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";

const font = "system-ui, -apple-system, sans-serif";
const quiet = "color-mix(in srgb, currentColor 65%, transparent)";
const input: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "13px 14px", border: "1px solid color-mix(in srgb, currentColor 22%, transparent)", borderRadius: 12,
  background: "var(--lineform-row, transparent)", color: "inherit", font: `400 17px/1.3 ${font}`,
};
const button: CSSProperties = { width: "100%", padding: "13px 16px", border: 0, borderRadius: 12, background: "var(--lineform-accent, #007aff)", color: "var(--lineform-on-accent, #fff)", font: `600 17px/1.3 ${font}`, cursor: "pointer" };

type FormProps = { title: ReactNode; message?: ReactNode; label: string; busy: boolean; error: string | null; onSubmit: () => void; children: ReactNode; after?: ReactNode };
function Form({ title, message, label, busy, error, onSubmit, children, after }: FormProps) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) onSubmit();
  };
  return (
    <form onSubmit={submit} style={{ width: "100%", maxWidth: 380, margin: "0 auto", padding: 24, boxSizing: "border-box", display: "grid", gap: 14, fontFamily: font }}>
      <h2 style={{ margin: 0, font: `700 24px/1.2 ${font}` }}>{title}</h2>
      {message && <p style={{ margin: 0, color: quiet, font: `400 16px/1.45 ${font}` }}>{message}</p>}
      {children}
      {error && <p role="alert" style={{ margin: 0, color: "var(--lineform-danger, #d70015)", font: `500 15px/1.4 ${font}` }}>{error}</p>}
      <button type="submit" disabled={busy} style={{ ...button, opacity: busy ? 0.6 : 1 }}>{label}</button>
      {after}
    </form>
  );
}

/**
 * Asks a guest what to call them. Shows nothing for people with accounts, or once they've said, so it can sit above the rest or stand in for
 * it. `optional` adds a Skip button.
 */
export function AskName({ title = "What's your name?", message, label = "Continue", optional = false }: { title?: ReactNode; message?: ReactNode; label?: string; optional?: boolean }) {
  const guest = useGuest();
  const [name, setName] = useState("");
  const [skipped, setSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!guest?.in || guest.name || skipped) return null;
  const save = () => {
    if (!name.trim()) return setError("Type your name first");
    setBusy(true);
    setError(null);
    lineform.guest!.setName(name.trim()).catch((e: Error) => setError(e.message)).finally(() => setBusy(false));
  };
  return (
    <Form title={title} message={message} label={label} busy={busy} error={error} onSubmit={save}
      after={optional && <button type="button" onClick={() => setSkipped(true)} style={{ ...button, background: "none", color: quiet }}>Skip</button>}>
      <input aria-label="Your name" autoComplete="given-name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} style={input} />
    </Form>
  );
}

export type EnterField = { name: string; label: string; /** Shows the number keyboard. */ digits?: boolean };
/**
 * Asks a guest for what gets them in, and sends it to guests.enter in the app's server. Use it when `useGuest()` says they aren't `in`:
 * `<EnterCode name="pin" label="Your PIN" digits />`, or `fields` for more than one. Shows nothing to anyone who's in.
 */
export function EnterCode({ title = "Enter your code", message, button: text = "Continue", name = "code", label = "Code", digits, fields = [{ name, label, digits }] }: {
  title?: ReactNode; message?: ReactNode; button?: string; name?: string; label?: string; digits?: boolean; fields?: EnterField[];
}) {
  const guest = useGuest();
  const id = useId();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!guest || guest.in) return null;
  const enter = () => {
    const missing = fields.find((f) => !answers[f.name]?.trim());
    if (missing) return setError(`Fill in “${missing.label}”`);
    setBusy(true);
    setError(null);
    lineform.guest!.enter(Object.fromEntries(fields.map((f) => [f.name, answers[f.name]!.trim()]))).catch((e: Error) => (setError(e.message), setBusy(false)));
  };
  return (
    <Form title={title} message={message} label={text} busy={busy} error={error} onSubmit={enter}>
      {fields.map((f) => (
        <div key={f.name} style={{ display: "grid", gap: 6 }}>
          <label htmlFor={`${id}${f.name}`} style={{ font: `600 15px/1.3 ${font}` }}>{f.label}</label>
          <input id={`${id}${f.name}`} inputMode={f.digits ? "numeric" : "text"} autoComplete="off" autoCapitalize="none" maxLength={200} value={answers[f.name] ?? ""}
            onChange={(e) => setAnswers((a) => ({ ...a, [f.name]: e.target.value }))} style={input} />
        </div>
      ))}
    </Form>
  );
}
