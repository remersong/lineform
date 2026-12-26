// The pieces Docs pages are written with.
import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "../router";

export const H = ({ children }: { children: ReactNode }) => <h2 className="mt-9 mb-2 text-[20px] font-bold tracking-tight">{children}</h2>;
export const P = ({ children }: { children: ReactNode }) => <p className="my-3">{children}</p>;
export const C = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-ink/[0.06] px-1.5 py-0.5 font-mono text-[0.86em]">{children}</code>;
export const A = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="font-semibold text-brand hover:underline">{children}</Link>;
export const List = ({ items }: { items: ReactNode[] }) => <ul className="my-3 list-disc space-y-1.5 pl-5 marker:text-muted">{items.map((it, i) => <li key={i}>{it}</li>)}</ul>;

export function Code({ children, lang }: { children: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-4">
      <pre className="overflow-x-auto rounded-[16px] bg-[#16161a] px-5 py-4 font-mono text-[13px] leading-[1.6] text-[#e8e8ec]">
        {lang && <span className="mb-1 block text-[11px] font-semibold text-white/40">{lang}</span>}
        {children.trim()}
      </pre>
      <button
        aria-label="Copy"
        onClick={() => navigator.clipboard.writeText(children.trim()).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
        className="absolute top-3 right-3 grid size-8 place-items-center rounded-[9px] bg-white/10 text-white/70 opacity-0 transition group-hover:opacity-100 hover:text-white"
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}

/** A diagram with a caption: concepts are easier to see than to read. */
export function Figure({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <figure className="my-6 rounded-[20px] bg-surface px-4 pt-6 pb-4 ring-1 ring-line">
      {children}
      <figcaption className="mt-4 text-center text-[13px] text-muted">{caption}</figcaption>
    </figure>
  );
}

export function Table({ rows, head }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="my-4 overflow-x-auto rounded-[16px] bg-tile ring-1 ring-line">
      <table className="w-full text-left text-[14px]">
        <thead>
          <tr>{head.map((h) => <th key={h} className="px-4 py-2.5 font-semibold text-muted">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="px-4 py-2.5 align-top">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
