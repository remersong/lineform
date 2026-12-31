import { useState } from "react";
import { api, type Account } from "../api";
import { NAME } from "../brand";
import { buttonClass, Notice, subtleButtonClass } from "../components";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const field = "h-12 w-full rounded-xl border border-line bg-surface px-3";

/** Asked once, of everyone (ADR-052). It doesn't say which ages matter, so there's no hint about what to answer. */
export function YourAge({ onSaved, onClosed }: { onSaved: (a: Account) => void; onClosed: () => void }) {
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thisYear = new Date().getFullYear();
  const ready = month !== "" && /^\d{4}$/.test(year) && Number(year) >= 1900 && Number(year) <= thisYear;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.sayAge(`${year}-${month.padStart(2, "0")}`);
      if (r.open) onSaved(await api.me());
      else setClosed(true);
    } catch (e) {
      setError((e as Error).message);
      setChecking(false);
    }
    setBusy(false);
  }

  if (closed)
    return (
      <Frame title={`You can't use ${NAME} yet`}>
        <p className="text-center text-muted">You need to be 13 or older. We've closed this account and will delete it in 14 days. If you picked the wrong date, write to us at the address on the <a href="/terms" className="underline">Terms page</a> before then.</p>
        <button onClick={onClosed} className={`${buttonClass} w-full justify-center py-2.5`}>OK</button>
      </Frame>
    );
  if (checking)
    return (
      <Frame title={`Born in ${MONTHS[Number(month) - 1]} ${year}?`}>
        <p className="text-center text-muted">You can't change this yourself later.</p>
        <div className="space-y-2">
          <button disabled={busy} onClick={save} className={`${buttonClass} w-full justify-center py-2.5`}>Yes, that's right</button>
          <button disabled={busy} onClick={() => setChecking(false)} className={`${subtleButtonClass} w-full justify-center py-2.5`}>Change it</button>
        </div>
      </Frame>
    );
  return (
    <Frame title="When were you born?">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) setChecking(true);
        }}
      >
        <div className="flex gap-2">
          <label className="flex-[3]">
            <span className="sr-only">Month</span>
            <select autoFocus value={month} onChange={(e) => setMonth(e.target.value)} autoComplete="bday-month" className={field}>
              <option value="" disabled>Month</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </label>
          <label className="flex-[2]">
            <span className="sr-only">Year</span>
            <input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="Year" autoComplete="bday-year" className={field} />
          </label>
        </div>
        <button disabled={!ready} className={`${buttonClass} w-full justify-center py-2.5`}>Continue</button>
        <p className="text-center text-[13.5px] text-muted">Some apps aren't for all ages. Apps and other people never see this.</p>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Frame>
  );
}

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-full place-items-center px-6">
      <div className="w-full max-w-sm space-y-5">
        <img src="/logo.svg" width={56} height={56} alt="" className="mx-auto" />
        <h1 className="text-center text-2xl font-extrabold tracking-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}
