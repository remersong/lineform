// What the landing page, /demo and /developers share.
import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { NAME } from "../brand";

export const h2 = "max-w-[18ch] text-[clamp(34px,5vw,64px)] leading-[1.04] font-semibold tracking-[-0.04em] text-balance";
export const h3 = "text-[26px] leading-tight font-semibold tracking-[-0.02em]";
export const lead = "mt-5 max-w-[60ch] text-[18px] lg:mt-6 lg:text-[20px] leading-[1.5] text-pretty";
export const focus = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d4ed8]";
export const button = `inline-flex h-13 items-center rounded-full bg-[#17181b] px-7 text-[17px] font-semibold text-white active:scale-[0.98] ${focus}`;
export const link = `font-semibold underline decoration-2 underline-offset-4 ${focus}`;
export const page = "h-full overflow-x-hidden overflow-y-auto bg-white text-[17px] leading-[1.55] text-[#17181b] [color-scheme:light]";

/** Stays at the top. The line under it shows once there's something scrolled beneath. */
export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-transparent bg-inherit transition-[border-color] group-data-scrolled/page:border-black/10">
      <nav className="mx-auto flex h-[60px] max-w-[1200px] items-center gap-4 px-5 text-[15px] font-medium sm:gap-7 sm:px-8 lg:h-[68px] lg:text-[16px]">
        <a href="/landing" className={`mr-auto flex items-center gap-2.5 text-[19px] font-semibold tracking-tight lg:text-[20px] ${focus}`}>
          <img src="/logo.svg" alt="" className="size-7 lg:size-8 in-data-[wash=dark]:brightness-0 in-data-[wash=light]:brightness-0 in-data-[wash=light]:invert" />
          <span className="max-[359px]:sr-only">{NAME}</span>
        </a>
        <a href="/demo" className={`hover:underline ${focus}`}>Demo</a>
        <a href="/landing#cost" className={`hidden hover:underline md:block ${focus}`}>Cost</a>
        <a href="/developers" className={`hidden hover:underline md:block ${focus}`}>Developers</a>
        <a href="/docs" className={`hidden hover:underline md:block ${focus}`}>Docs</a>
        <a href="/landing#download" className={`hover:underline ${focus}`}>Download</a>
        <a href="/signin" className={`whitespace-nowrap hover:underline ${focus}`}>Sign in</a>
      </nav>
    </header>
  );
}

/** A name and what it means. On phones the text folds away under the name, or the page would be all lists. */
export function Fold({ title, dt, dd, children }: { title: string; dt: string; dd: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <dt className={`font-semibold ${dt}`}>
        <span className="max-lg:hidden">{title}</span>
        <button aria-expanded={open} onClick={() => setOpen(!open)} className={`flex min-h-12 w-full items-center justify-between gap-3 text-left lg:hidden ${focus}`}>
          {title}
          <ChevronDown aria-hidden className={`size-5 shrink-0 text-black/55 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      </dt>
      <dd className={`text-pretty text-black/75 max-lg:pb-3 ${open ? "" : "max-lg:hidden"} ${dd}`}>{children}</dd>
    </>
  );
}
