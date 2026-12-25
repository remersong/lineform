import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import type { Capabilities } from "@euclid/contracts";
import type { App } from "./api";
import { Link } from "./router";

const EMOJI = /\p{Extended_Pictographic}/u;

/** An app's tile icon: its emoji, or its initial on its color. */
export function AppIcon({ app, size = 64 }: { app: Pick<App, "name" | "icon" | "color">; size?: number }) {
  const emoji = app.icon && EMOJI.test(app.icon) ? app.icon : null;
  return (
    <div
      aria-hidden
      className="grid shrink-0 place-items-center rounded-[22%] font-semibold text-white shadow-sm"
      style={{ width: size, height: size, background: app.color ?? "#475569", fontSize: size * (emoji ? 0.5 : 0.42) }}
    >
      {emoji ?? app.name.trim().charAt(0).toUpperCase()}
    </div>
  );
}

export function Page({ title, back, actions, children }: { title: string; back?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto min-h-full max-w-3xl px-4 pb-16 sm:px-6">
      <header className="flex items-center gap-3 py-5">
        {back && (
          <Link to={back} aria-label="Back" className="-ml-2 rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <ArrowLeft className="size-5" />
          </Link>
        )}
        <h1 className="flex-1 truncate text-xl font-semibold">{title}</h1>
        {actions}
      </header>
      {children}
    </div>
  );
}

export function Notice({ tone = "neutral", children }: { tone?: "neutral" | "error"; children: ReactNode }) {
  const styles =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
      : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300";
  return <div className={`rounded-2xl border px-4 py-3 text-sm ${styles}`}>{children}</div>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-10 text-sm text-slate-500">
      <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
      {label}…
    </div>
  );
}

export const buttonClass =
  "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 " +
  "bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200";

export const subtleButtonClass =
  "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 " +
  "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800";

const hasCapabilities = (c: Capabilities) => c.connects.length + c.services.length + c.reads.length + c.device.length > 0;

/**
 * What an app connects to, shown to everyone who uses it (ADR-025): there are no permission prompts, so this is how
 * people know. `appName` turns app ids into names where the viewer can see them.
 */
export function CapabilityList({ capabilities: c, appName }: { capabilities: Capabilities; appName?: (id: string) => string | undefined }) {
  if (!hasCapabilities(c)) return <p className="text-sm text-slate-500">Doesn't connect to anything outside Euclid.</p>;
  const rows: [string, string][] = [];
  if (c.connects.length) rows.push(["Connects to", c.connects.map((h) => h.replace(/^\*\./, "")).join(", ")]);
  if (c.services.length) rows.push(["Through Euclid", c.services.join(", ")]);
  if (c.reads.length) rows.push(["Reads data from", c.reads.map((id) => appName?.(id) ?? `another app (${id.slice(0, 8)})`).join(", ")]);
  if (c.device.includes("location")) rows.push(["Uses", "your location"]);
  return (
    <dl className="space-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-2">
          <dt className="shrink-0 text-slate-500">{k}:</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
