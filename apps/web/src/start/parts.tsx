// What /start and /start/paste are made of.
import { Check, ChevronDown, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";

const focus = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand";
export const primary = `inline-flex items-center gap-2 rounded-[11px] bg-ink px-4 py-2.5 text-[15px] font-semibold text-canvas transition hover:opacity-85 active:scale-[0.98] disabled:opacity-35 ${focus}`;
export const secondary = `inline-flex items-center gap-2 rounded-[11px] bg-tile px-4 py-2.5 text-[15px] font-semibold ring-1 ring-ink/20 transition ring-inset hover:ring-ink/50 active:scale-[0.98] disabled:opacity-35 ${focus}`;
export const under = `font-semibold underline decoration-ink/35 underline-offset-[3px] hover:decoration-ink ${focus}`;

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

/** Something to paste into a box, with what it goes in. */
export function Value({ name, text }: { name: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 border-t border-line py-2 first:border-0">
      <span className="w-12 shrink-0 text-[14px] text-muted">{name}</span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold break-all select-text">{text}</span>
      <button
        aria-label={`Copy ${text}`}
        onClick={() => navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1800)), () => {})}
        className={`grid size-9 shrink-0 place-items-center rounded-[9px] text-muted transition hover:bg-ink/5 hover:text-ink ${focus}`}
      >
        {copied ? <Check className="size-[18px]" /> : <Copy className="size-[18px]" />}
      </button>
    </div>
  );
}

/** Something more, under a line that says what. */
export const More = ({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) => (
  <details className={`group/more ${className}`}>
    <summary className={`inline-flex cursor-pointer list-none items-center gap-1 text-[15px] font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden ${focus}`}>
      {title} <ChevronDown aria-hidden className="size-4 transition group-open/more:rotate-180 motion-reduce:transition-none" />
    </summary>
    {children}
  </details>
);

/** A message to give an AI, shown as it is, with a button to copy it. */
export function Message({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div>
      <pre className="max-h-64 overflow-auto rounded-[12px] bg-surface px-4 py-3 font-sans text-[14.5px] leading-relaxed whitespace-pre-wrap ring-1 ring-line select-text">{text}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        {children}
        <CopyButton text={text} main>Copy the message</CopyButton>
      </div>
    </div>
  );
}

export const inputClass = "w-full rounded-[12px] bg-tile px-4 py-3 text-[15px] leading-relaxed ring-1 ring-line outline-none focus:ring-2 focus:ring-brand";
