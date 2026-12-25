import { LogOut } from "lucide-react";
import { api, type Account as AccountType } from "../api";
import { Page, subtleButtonClass } from "../components";

export function Account({ account, onSignedOut }: { account: AccountType; onSignedOut: () => void }) {
  async function signOut() {
    await api.logout().catch(() => {});
    onSignedOut();
  }
  return (
    <Page title="Account" back="/">
      <div className="space-y-6">
        <dl className="rounded-2xl border border-slate-200 px-4 py-3 dark:border-slate-800">
          <dt className="text-xs text-slate-500">Signed in as</dt>
          <dd className="font-medium">{account.email}</dd>
        </dl>
        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
          <h2 className="font-medium text-slate-900 dark:text-slate-100">Build apps from a terminal</h2>
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100">
            {`euclid login --email ${account.email} --api ${location.origin}\neuclid create "My App"\neuclid deploy --promote`}
          </pre>
        </section>
        <button className={subtleButtonClass} onClick={signOut}>
          <LogOut className="size-4" /> Sign out
        </button>
        <a href="/third-party-notices.txt" className="block text-xs text-slate-400 underline">
          Open-source notices
        </a>
      </div>
    </Page>
  );
}
