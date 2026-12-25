import { Bot, LogOut, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Account as AccountType } from "../api";
import { Page, subtleButtonClass } from "../components";
import { relativeTime } from "../versions";

type Token = Awaited<ReturnType<typeof api.tokens>>["tokens"][number];

export function Account({ account, onSignedOut }: { account: AccountType; onSignedOut: () => void }) {
  const [tokens, setTokens] = useState<Token[] | null>(null);
  useEffect(() => {
    api.tokens().then((r) => setTokens(r.tokens), () => setTokens([]));
  }, []);

  async function signOut() {
    await api.logout().catch(() => {});
    onSignedOut();
  }

  async function disconnect(t: Token) {
    if (!window.confirm(`Disconnect ${t.label ?? "this connection"}? It stops working right away.`)) return;
    await api.revokeToken(t.id);
    setTokens((list) => list?.filter((x) => x.id !== t.id) ?? null);
  }

  return (
    <Page title="Account" back="/">
      <div className="space-y-6">
        <dl className="rounded-2xl border border-line px-4 py-3">
          <dt className="text-xs text-muted">Signed in as</dt>
          <dd className="font-medium">{account.email}</dd>
        </dl>

        <WhatsNewSetting />
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted">Build apps by chatting</h2>
          <p className="text-sm text-muted">
            In Claude, add a custom connector with this URL, then ask it to build or change an app. It makes drafts; you try them here and decide what
            goes live.
          </p>
          <code className="block overflow-x-auto rounded-xl bg-tile p-3 text-sm select-text">{location.origin}/mcp</code>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted">Connected</h2>
          {tokens?.length === 0 && <p className="text-sm text-muted">Nothing connected yet.</p>}
          {tokens && tokens.length > 0 && (
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {tokens.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                  {t.kind === "mcp" ? <Bot className="size-4 text-muted" /> : <Terminal className="size-4 text-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{t.label ?? (t.kind === "mcp" ? "AI assistant" : "Command line")}</span>
                    <span className="text-xs text-muted">
                      Connected {relativeTime(t.createdAt)}
                      {t.lastUsedAt ? ` · last used ${relativeTime(t.lastUsedAt)}` : ""}
                    </span>
                  </span>
                  <button className={subtleButtonClass} onClick={() => disconnect(t)}>
                    Disconnect
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-2 text-sm text-muted">
          <h2 className="font-medium text-ink">Build apps from a terminal</h2>
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100">{`euclid login --api ${location.origin}\neuclid create "My App"\neuclid deploy --promote`}</pre>
        </section>
        <button className={subtleButtonClass} onClick={signOut}>
          <LogOut className="size-4" /> Sign out
        </button>
        <a href="/third-party-notices.txt" className="block text-xs text-muted underline">
          Open-source notices
        </a>
      </div>
    </Page>
  );
}

/** "What's new" under apps in the Library: the maker's note when an app you use gets a new version. On by default. */
function WhatsNewSetting() {
  const [on, setOn] = useState(() => localStorage.getItem("euclid.whatsNew") !== "off");
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted">Library</h2>
      <label className="flex items-center justify-between gap-4 rounded-2xl bg-tile px-4 py-3 ring-1 ring-line">
        <span className="text-sm">
          <span className="font-semibold">Show what's new</span>
          <span className="block text-muted">When an app you use gets a new version, show its maker's note under it.</span>
        </span>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            localStorage.setItem("euclid.whatsNew", e.target.checked ? "on" : "off");
          }}
          className="size-5 accent-[var(--brand)]"
        />
      </label>
    </section>
  );
}
