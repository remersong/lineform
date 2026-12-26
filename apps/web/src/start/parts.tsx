import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";

export const primary = "inline-flex items-center gap-2 rounded-[11px] bg-brand px-4 py-2.5 text-[14.5px] font-semibold text-white transition hover:brightness-110 disabled:opacity-35";
export const secondary = "inline-flex items-center gap-2 rounded-[11px] bg-tile px-4 py-2.5 text-[14.5px] font-semibold ring-1 ring-line transition hover:ring-ink/30 disabled:opacity-35";

export function CopyButton({ text, children, main = false, onCopied }: { text: string | (() => string | Promise<string>); children: ReactNode; main?: boolean; onCopied?: () => void }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
      setState("copied");
      onCopied?.();
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1800);
  }
  return (
    <button onClick={copy} className={main ? primary : secondary}>
      {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : children}</span>
    </button>
  );
}

/** A message to give an AI, shown as it is, with a button to copy it. */
export function Message({ text, main = true, onCopied, children }: { text: string; main?: boolean; onCopied?: () => void; children?: ReactNode }) {
  return (
    <div>
      <pre className="max-h-64 overflow-auto rounded-[12px] bg-surface px-4 py-3 font-sans text-[14.5px] leading-relaxed whitespace-pre-wrap ring-1 ring-line select-text">{text}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        {children}
        <CopyButton text={text} main={main} onCopied={onCopied}>Copy message</CopyButton>
      </div>
    </div>
  );
}

export const inputClass = "w-full rounded-[12px] bg-tile px-4 py-3 text-[15px] leading-relaxed ring-1 ring-line outline-none focus:ring-2 focus:ring-brand";
