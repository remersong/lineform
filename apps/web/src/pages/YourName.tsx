import { useState } from "react";
import { api, type Account } from "../api";
import { buttonClass, Notice } from "../components";

/** Asked once, of anyone without a name: otherwise people would see part of their email address. */
export function YourName({ onSaved }: { onSaved: (a: Account) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    await api.updateMe({ displayName: name.trim() }).then(onSaved, (err: Error) => setError(err.message));
    setBusy(false);
  }
  return (
    <main className="grid min-h-full place-items-center px-6">
      <form onSubmit={save} className="w-full max-w-sm space-y-5">
        <img src="/logo.svg" width={56} height={56} alt="" className="mx-auto" />
        <label htmlFor="your-name" className="block text-center text-2xl font-extrabold tracking-tight">What should people call you?</label>
        <input id="your-name" autoFocus maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-line bg-transparent px-3 py-2.5" />
        <button disabled={busy || !name.trim()} className={`${buttonClass} w-full justify-center py-2.5`}>Continue</button>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </main>
  );
}
