import { Bot, Download, LogOut, Terminal, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type ProfileChoice } from "../api";
import { downloadApps } from "../code-transfer";
import { AppIcon, Avatar, buttonClass, Notice, Page, subtleButtonClass, Switch } from "../components";
import { Link } from "../router";
import { useWorkspace } from "../shell";
import { relativeTime } from "../versions";

type Token = Awaited<ReturnType<typeof api.tokens>>["tokens"][number];

export function Account({ onSignedOut }: { onSignedOut: () => void }) {
  const { account } = useWorkspace();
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
        <ProfileSettings />
        <dl className="rounded-2xl border border-line px-4 py-3">
          <dt className="text-xs text-muted">Signed in as</dt>
          <dd className="font-medium">{account.email}</dd>
        </dl>

        <WhatsNewSetting />
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted">Build apps by chatting</h2>
          <p className="text-sm text-muted">
            The steps are under New app. For Claude chat, add a custom connector with this URL. It makes drafts; you try them here and decide what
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
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100">{`lineform login --api ${location.origin}\nlineform create "My App"\nlineform deploy --promote`}</pre>
        </section>
        <button className={subtleButtonClass} onClick={signOut}>
          <LogOut className="size-4" /> Sign out
        </button>
        <DeleteAccount onDeleted={onSignedOut} />
        <a href="/third-party-notices.txt" className="block text-xs text-muted underline">
          Open-source notices
        </a>
      </div>
    </Page>
  );
}

/** Deleting takes your apps with it, for everyone in them, so it offers a copy and asks for your email. */
function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const { account, apps, members } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<"copy" | "delete" | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = apps?.owned ?? [];
  const run = (what: "copy" | "delete", work: Promise<unknown>, then: () => void) => {
    setBusy(what);
    setError(null);
    void work.then(then, (e: Error) => setError(e.message)).finally(() => setBusy(null));
  };
  if (!open)
    return (
      <button className={`${subtleButtonClass} text-red-700 dark:text-red-400`} disabled={!apps} onClick={() => setOpen(true)}>
        <Trash2 className="size-4" /> Delete account
      </button>
    );
  return (
    <section className="space-y-4 rounded-2xl border border-red-200 p-5 dark:border-red-900">
      <h2 className="text-lg font-bold">Delete your account?</h2>
      {mine.length > 0 && (
        <>
          <p className="text-sm">{mine.length === 1 ? "This app is" : `These ${mine.length} apps are`} deleted for everyone, with all the data in {mine.length === 1 ? "it" : "them"}:</p>
          <ul className="divide-y divide-line rounded-xl bg-tile ring-1 ring-line">
            {mine.map((a) => {
              const others = (members[a.id]?.length ?? 1) - 1;
              return (
                <li key={a.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                  <AppIcon app={a} size={28} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{a.name}</span>
                  {others > 0 && <span className="text-muted">{others === 1 ? "1 other person uses it" : `${others} other people use it`}</span>}
                </li>
              );
            })}
          </ul>
          <p className="text-sm">Save a copy first if you might want {mine.length === 1 ? "it" : "them"} again. We don't keep one.</p>
          <button className={buttonClass} disabled={!!busy} onClick={() => run("copy", downloadApps(mine), () => setSaved(true))}>
            <Download className="size-4" /> {busy === "copy" ? "Getting your apps…" : saved ? "Downloaded" : "Download my apps and data"}
          </button>
        </>
      )}
      <p className="text-sm">Your profile, friends, and what you added in other people's apps are deleted too. This can't be undone.</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run("delete", api.deleteAccount(typed), onDeleted);
        }}
      >
        <label className="block space-y-1">
          <span className="text-sm">Type <b className="select-text">{account.email}</b> to confirm</span>
          <input value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} className="w-full rounded-xl border border-line bg-surface px-3 py-2" />
        </label>
        <div className="flex gap-2">
          <button className="rounded-xl bg-red-600 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-40" disabled={!!busy || typed.trim().toLowerCase() !== account.email.toLowerCase()}>
            {busy === "delete" ? "Deleting…" : "Delete account"}
          </button>
          <button type="button" className={subtleButtonClass} onClick={() => (setOpen(false), setTyped(""))}>Cancel</button>
        </div>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}

/** "What's new" in Home's Activity: the maker's note when an app you use gets a new version. On by default. */
function WhatsNewSetting() {
  const [on, setOn] = useState(() => localStorage.getItem("lineform.whatsNew") !== "off");
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted">Home</h2>
      <label className="flex items-center justify-between gap-4 rounded-2xl bg-tile px-4 py-3 ring-1 ring-line">
        <span className="text-sm">
          <span className="font-semibold">Show what's new</span>
          <span className="block text-muted">When an app you use gets a new version, show its maker's note in Activity.</span>
        </span>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            localStorage.setItem("lineform.whatsNew", e.target.checked ? "on" : "off");
          }}
          className="size-5 accent-[var(--brand)]"
        />
      </label>
    </section>
  );
}

/** Shrinks a chosen photo to a small square on this device. Re-drawing it also leaves out where it was taken. */
async function squarePicture(file: File, size = 320): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) throw new Error("That file isn't a picture this browser can read");
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const side = Math.min(image.width, image.height);
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff"; // behind transparent pictures, which JPEG would make black
  pen.fillRect(0, 0, size, size);
  pen.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't read that picture"))), "image/jpeg", 0.85));
}

/** Your profile (ADR-036): picture, name, a line about you, and which apps friends see. */
function ProfileSettings() {
  const { account, setAccount, reload } = useWorkspace();
  const [name, setName] = useState(account.displayName ?? "");
  const [about, setAbout] = useState(account.about ?? "");
  const [apps, setApps] = useState<ProfileChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const loadApps = () => api.profileApps().then((r) => setApps(r.apps), (e: Error) => setError(e.message));
  useEffect(() => void loadApps(), []);
  const run = (work: Promise<unknown>) => {
    setError(null);
    return work.catch((e: Error) => setError(e.message));
  };
  const dirty = name.trim() !== (account.displayName ?? "") || about.trim() !== (account.about ?? "");
  const row = "flex items-center gap-3 border-t border-line px-4 py-3 first:border-0";

  return (
    <>
      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-sm font-medium text-muted">Profile</h2>
          <Link to="/people/me" className="text-sm font-semibold text-brand">See it as friends do</Link>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap items-start gap-5 rounded-2xl bg-tile p-4 ring-1 ring-line">
          <div className="space-y-2 text-center">
            <Avatar person={{ id: account.id, name: account.displayName ?? account.email, picture: account.picture }} size={88} />
            <label className="block cursor-pointer text-sm font-semibold text-brand focus-within:underline">
              {account.picture ? "Change" : "Add picture"}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void run(squarePicture(file).then(api.setPicture).then(setAccount));
                }}
              />
            </label>
            {account.picture && <button onClick={() => run(api.removePicture().then(setAccount))} className="text-sm text-muted hover:text-ink">Remove</button>}
          </div>
          <form
            className="min-w-0 flex-1 basis-60 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(api.updateMe({ displayName: name.trim(), about: about.trim() || null }).then((a) => (setAccount(a), setSaved(true), setTimeout(() => setSaved(false), 1500))));
            }}
          >
            <label className="block space-y-1">
              <span className="text-xs text-muted">Name</span>
              <input value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-line bg-surface px-3 py-2" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-muted">About you</span>
              <input value={about} maxLength={160} onChange={(e) => setAbout(e.target.value)} className="w-full rounded-xl border border-line bg-surface px-3 py-2" />
            </label>
            <button className={buttonClass} disabled={!saved && (!dirty || !name.trim())}>{saved ? "Saved" : "Save"}</button>
            <p className="text-[13px] text-muted">People you share an app with see your name and picture. Friends also see the line about you and the apps you show.</p>
          </form>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted">Apps on your profile</h2>
        <div className="rounded-2xl bg-tile ring-1 ring-line">
          <label className={row}>
            <span className="flex-1 text-sm">
              <span className="font-semibold">Show my apps to friends</span>
              <span className="block text-muted">Also decides for apps you get later. They never see what's in an app.</span>
            </span>
            <Switch checked={!!account.showApps} label="Show my apps to friends" onChange={(on) => run(api.updateMe({ showApps: on }).then(setAccount).then(loadApps).then(reload))} />
          </label>
          {apps?.map((a) => (
            <label key={a.id} className={row}>
              <AppIcon app={a} size={30} />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-semibold">{a.name}</span>
                {!a.allowed && <span className="text-muted">Its owner keeps it off profiles</span>}
              </span>
              {a.allowed && (
                <Switch
                  checked={a.shown}
                  label={`Show ${a.name} on your profile`}
                  onChange={(on) => {
                    setApps((list) => list!.map((x) => (x.id === a.id ? { ...x, shown: on } : x)));
                    void run(api.showOnProfile(a.id, on)).then(loadApps);
                  }}
                />
              )}
            </label>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted">Friends</h2>
        <label className="flex items-center gap-3 rounded-2xl bg-tile px-4 py-3 ring-1 ring-line">
          <span className="flex-1 text-sm">
            <span className="font-semibold">Friend requests</span>
            <span className="block text-muted">From people you share an app with. When off, people can only add you with your link.</span>
          </span>
          <Switch checked={account.friendRequests} label="Friend requests" onChange={(on) => run(api.updateMe({ friendRequests: on }).then(setAccount))} />
        </label>
      </section>
    </>
  );
}
