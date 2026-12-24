import { useEffect, useState } from "react";
import { api } from "../api";
import { buttonClass, Notice } from "../components";

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [methods, setMethods] = useState<{ dev: boolean; google: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.methods().then(setMethods, () => setMethods({ dev: false, google: false }));
  }, []);

  async function devLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.devLogin(email);
      onSignedIn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-full place-items-center px-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1 text-center">
          <h1 className="text-3xl font-semibold tracking-tight">Euclid</h1>
          <p className="text-slate-500">Your apps, without the infrastructure.</p>
        </div>
        {methods?.dev && (
          <form onSubmit={devLogin} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Email</span>
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700"
              />
            </label>
            <button disabled={busy} className={`${buttonClass} w-full justify-center py-2.5`}>
              Sign in
            </button>
            <p className="text-center text-xs text-slate-400">Development sign-in: no password, local only.</p>
          </form>
        )}
        {methods && !methods.dev && !methods.google && <Notice>Sign-in isn't set up on this server yet.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </main>
  );
}
