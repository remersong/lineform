// What an app is made of, for people who write code. The landing page links here.
import { useState } from "react";
import { NAME } from "../brand";
import { FILES, LIMITS, NOT_FOR, SPECS } from "./landing-content";
import { button, Fold, h3, Header, lead, link, page } from "./landing-parts";

export default function Developers() {
  const [file, setFile] = useState(0);
  const [, about, code] = FILES[file]!;
  return (
    <div className={page}>
      <Header />
      <main className="mx-auto w-full max-w-[1200px] px-5 pt-10 pb-20 sm:px-8 lg:pt-16 lg:pb-28">
      <h1 className="text-[clamp(42px,7vw,88px)] leading-[0.98] font-semibold tracking-[-0.05em]">For developers</h1>
      <p className={lead}>
        A {NAME} app is a React front end, a manifest that declares its data and access rules, and an optional server. You don't write auth, set up a database or configure hosting. This is Turns, an app for a house's chores, which the docs use too.
      </p>

      <div className="mt-8 min-w-0 lg:mt-12">
        <div role="tablist" aria-label="Files" className="flex gap-x-7 overflow-x-auto">
          {FILES.map(([name], i) => (
            <button key={name} role="tab" aria-selected={i === file} onClick={() => setFile(i)} className={`shrink-0 border-b-[3px] pb-2 font-mono text-[15px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1d4ed8] ${i === file ? "border-[#17181b]" : "border-transparent text-black/65 hover:text-black"}`}>{name}</button>
          ))}
        </div>
        <div role="tabpanel">
          <p className="mt-5 max-w-[62ch]">{about}</p>
          <pre className="mt-4 overflow-x-auto bg-[#f5f5f6] px-4 py-4 font-mono text-[13px] lg:py-5 lg:text-[14px] leading-[1.7] sm:px-7 lg:min-h-[430px]">{code}</pre>
        </div>
      </div>

      <h3 className={`${h3} mt-12 lg:mt-16`}>The details</h3>
      <dl className="mt-3 grid gap-x-14 md:grid-cols-2 lg:mt-6 lg:gap-y-7 lg:grid-cols-3">
        {SPECS.map(([t, d]) => (
          <div key={t}><Fold title={t} dt="text-[18px]" dd="text-[16px] lg:mt-0.5">{d}</Fold></div>
        ))}
      </dl>

      <div className="mt-10 grid gap-10 md:grid-cols-2 lg:mt-16 lg:gap-14">
        <div>
          <h3 className={h3}>Limits</h3>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-8 gap-y-2">
            {LIMITS.map(([t, d]) => <div key={t} className="contents"><dt>{t}</dt><dd className="font-semibold">{d}</dd></div>)}
          </dl>
        </div>
        <div>
          <h3 className={h3}>When to use something else</h3>
          <ul className="mt-5 space-y-2">{NOT_FOR.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
      <p className="mt-10 max-w-[64ch] lg:mt-12 text-pretty">
        To move an app elsewhere, take the code and data with you. The React code is yours, and calls to {NAME} are kept in <code className="font-mono text-[0.9em]">src/data.ts</code>, so that's the part you'd replace. <a href="/docs" className={link}>Read the docs</a>
      </p>
      <p className="mt-6 max-w-[64ch] text-pretty">
        The Mac app keeps your apps as folders, so you can use your own editor, with a live preview beside it. <a href="/download/mac" className={link}>Get the Mac app</a>
      </p>
      <a href="/docs" className={`${button} mt-9`}>Read the docs</a>
      </main>
    </div>
  );
}
