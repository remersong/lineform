import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
type ConsoleLevel = "log" | "info" | "warn" | "error";

export type ConsoleLine = { level: ConsoleLevel; text: string; source: string; key: string };

const COLORS: Record<ConsoleLevel, string> = { log: "", info: "text-sky-600 dark:text-sky-400", warn: "text-amber-600 dark:text-amber-400", error: "text-red-600 dark:text-red-400" };

/** The preview's console: what the app logged, here or on the phone. */
export function ConsolePanel({ lines, onClear }: { lines: ConsoleLine[]; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const errors = lines.filter((l) => l.level === "error").length;
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "end" });
  }, [lines.length, open]);
  return (
    <div className="shrink-0 border-t border-slate-200 bg-white text-xs dark:border-[#333] dark:bg-[#1e1e1e]">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium">
        {open ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
        Console
        <span className="text-slate-400">{lines.length || ""}</span>
        {errors > 0 && <span className="rounded bg-red-100 px-1.5 text-red-700 dark:bg-red-950 dark:text-red-300">{errors} error{errors === 1 ? "" : "s"}</span>}
        <span className="flex-1" />
        {open && lines.length > 0 && (
          <span role="button" tabIndex={0} onClick={(e) => (e.stopPropagation(), onClear())} className="text-slate-400 hover:text-slate-600">
            Clear
          </span>
        )}
      </button>
      {open && (
        <div className="max-h-48 overflow-y-auto px-3 pb-2 font-mono">
          {lines.length === 0 && <p className="py-2 text-slate-400">Nothing logged yet. console.log from the app shows up here, from the preview, its server and your iPhone.</p>}
          {lines.map((l) => (
            <div key={l.key} className={`flex gap-2 border-b border-slate-100 py-0.5 dark:border-[#2a2a2a] ${COLORS[l.level]}`}>
              <span className="shrink-0 text-slate-400">{l.source}</span>
              <span className="break-all whitespace-pre-wrap">{l.text}</span>
            </div>
          ))}
          <div ref={end} />
        </div>
      )}
    </div>
  );
}
