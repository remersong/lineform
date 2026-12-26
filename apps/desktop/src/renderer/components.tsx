import { X } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Button({ primary, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  const style = primary
    ? "bg-sky-600 text-white hover:bg-sky-500 disabled:hover:bg-sky-600"
    : "border border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800";
  return <button className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium disabled:opacity-50 ${style} ${className}`} {...rest} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:border-slate-300 [&_input]:bg-transparent [&_input]:px-2.5 [&_input]:py-1.5 dark:[&_input]:border-slate-700">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      {children}
    </label>
  );
}

export function ErrorNotice({ message, details, onDismiss }: { message: string; details?: string[]; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap">{message.split("\n")[0]}</p>
        {details && details.length > 0 && <pre className="mt-1 overflow-x-auto text-xs whitespace-pre-wrap">{details.join("\n")}</pre>}
      </div>
      {onDismiss && (
        <button aria-label="Dismiss" onClick={onDismiss}>
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-20 grid place-items-center bg-slate-950/30 p-6">
      <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const VIA: Record<string, string> = { mcp: "from an AI chat", cli: "from a computer", web: "from the web" };

export function relativeTime(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
