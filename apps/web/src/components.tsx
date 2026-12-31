import { NAME } from "./brand";
import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Capabilities } from "@lineform/contracts";
import type { Rated } from "./api";
import { Link } from "./router";

export { AppIcon } from "./icon";

/** A page in the hub's style: a back link and title on the brand-tinted background, content in a centered column. */
export function Page({ title, back, actions, children, wide = false }: { title: string; back?: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto min-h-full px-4 pb-16 sm:px-6 ${wide ? "max-w-5xl" : "max-w-3xl"}`}>
      <header className="flex items-center gap-3 py-5">
        {back && (
          <Link to={back} aria-label="Back" className="-ml-2 rounded-xl p-2 text-muted transition hover:bg-tile hover:text-ink">
            <ArrowLeft className="size-5" />
          </Link>
        )}
        <h1 className="flex-1 truncate text-2xl font-extrabold tracking-tight">{title}</h1>
        {actions}
      </header>
      {children}
    </div>
  );
}

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** Someone's picture, or their initial on a color of their own. Decorative: their name is always next to it. */
export function Avatar({ person, size = 36 }: { person: { id: string; name: string; picture?: string | null }; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (person.picture && failed !== person.picture)
    return <img src={person.picture} alt="" width={size} height={size} onError={() => setFailed(person.picture!)} className="shrink-0 rounded-full bg-ink/10 object-cover" style={{ width: size, height: size }} />;
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue(person.id)} 55% 50%)` }}>
      {person.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** A titled group on a card, like the hub's settings pages. */
export function Group({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className="space-y-2">
      {title && <h2 className="px-1 text-[13px] font-semibold text-muted">{title}</h2>}
      <div className={`rounded-2xl bg-tile p-4 ring-1 ring-line ${className}`}>{children}</div>
    </section>
  );
}

export function Notice({ tone = "neutral", children }: { tone?: "neutral" | "error"; children: ReactNode }) {
  const styles =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
      : "border-line bg-tile text-ink";
  return <div className={`rounded-2xl border px-4 py-3 text-sm ${styles}`}>{children}</div>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-10 text-sm text-muted">
      <span className="size-4 animate-spin rounded-full border-2 border-brand/25 border-t-brand" />
      {label}…
    </div>
  );
}

/** An on/off switch. Put it in a <label> with its text. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={`relative h-7 w-12 shrink-0 rounded-full transition ${checked ? "bg-[var(--accent,var(--color-brand))]" : "bg-ink/20"}`}>
      <span className={`absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`} />
    </button>
  );
}

export const buttonClass =
  "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition disabled:opacity-50 " +
  "bg-brand text-white shadow-[0_3px_10px_-4px_var(--brand)] hover:brightness-110 active:scale-[0.98]";

export const subtleButtonClass =
  "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition disabled:opacity-50 " +
  "text-ink hover:bg-tile active:scale-[0.98]";

const hasCapabilities = (c: Capabilities) => c.connects.length + c.services.length + c.reads.length + c.device.length > 0;

/** "18+: dating". Who an app is for, and what makes it so (ADR-052). */
export function AgeLine({ app }: { app: Pick<Rated, "ageRating" | "contains" | "raised"> }) {
  return (
    <p className="text-sm">
      {app.ageRating === null ? (
        <span className="text-muted">No age rating. Its maker hasn't said what's in it, so people under 18 can't open it.</span>
      ) : (
        <>
          <span className="text-muted">Ages:</span> {app.ageRating}+{app.contains.length > 0 && `, for ${new Intl.ListFormat("en").format(app.contains)}`}
          {app.raised && `. ${NAME} raised it after a report`}
        </>
      )}
    </p>
  );
}

/** Who can see what you add to an app (ADR-053). */
export function PrivacyLines({ lines, title = "Who can see what you add" }: { lines: string[]; title?: string }) {
  if (!lines.length) return null;
  return (
    <div className="rounded-2xl bg-tile px-4 py-3 text-left text-[14px] ring-1 ring-line">
      <p className="mb-1 font-semibold">{title}</p>
      <ul className="space-y-1 text-muted">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}

/**
 * What an app connects to, shown to everyone who uses it (ADR-025). Nobody is asked about these, so this is how people
 * know; what an app gets about you is asked (ADR-046). `appName` turns app ids into names where the viewer can see them.
 */
export function CapabilityList({ capabilities: c, appName }: { capabilities: Capabilities; appName?: (id: string) => string | undefined }) {
  if (!hasCapabilities(c)) return <p className="text-sm text-muted">Doesn't connect to anything outside {NAME}.</p>;
  const rows: [string, string][] = [];
  if (c.connects.length) rows.push(["Connects to", c.connects.map((h) => h.replace(/^\*\./, "")).join(", ")]);
  if (c.services.length) rows.push([`Through ${NAME}`, c.services.join(", ")]);
  if (c.reads.length) rows.push(["Reads data from", c.reads.map((id) => appName?.(id) ?? `another app (${id.slice(0, 8)})`).join(", ")]);
  if (c.device.includes("location")) rows.push(["Uses", "your location"]);
  return (
    <dl className="space-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-2">
          <dt className="shrink-0 text-muted">{k}:</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
