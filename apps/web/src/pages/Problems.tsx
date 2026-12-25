import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type App, type RecordedError } from "../api";
import { relativeTime } from "../versions";

/** Errors people hit in the last 30 days, grouped by message (recorded automatically by the SDK and shells). */
export function Problems({ app }: { app: App }) {
  const [errors, setErrors] = useState<RecordedError[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api.errors(app.id).then((r) => setErrors(r.errors), () => setErrors([]));
  }, [app.id]);
  if (!errors) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-slate-500">Problems</h2>
      {errors.length === 0 ? (
        <p className="text-sm text-slate-500">No errors in the last 30 days.</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {errors.map((e) => (
            <li key={e.message} className="px-4 py-3">
              <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen(open === e.message ? null : e.message)}>
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.message}</span>
                  <span className="text-xs text-slate-500">
                    {e.count}× by {e.people} {e.people === 1 ? "person" : "people"} · version{e.versions.length > 1 ? "s" : ""} {e.versions.join(", ")}
                    {e.surface ? ` · ${e.surface === "ios" ? "iPhone" : e.surface}` : ""} · last {relativeTime(e.lastSeen)}
                  </span>
                </span>
              </button>
              {open === e.message && e.stack && (
                <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs whitespace-pre-wrap text-slate-100">{e.stack}</pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
