import { NAME } from "../brand";
import { useEffect, useState } from "react";
import { api } from "../api";
import { AppIcon, buttonClass, Notice, Page, Spinner } from "../components";
import { navigate } from "../router";

/** /invite/<token>: who invited you to what, and Accept. (Signed-out visitors sign in first and land back here.) */
export function Invite({ token }: { token: string }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.invite>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.invite(token).then(setInfo, (e: Error) => setError(e.message));
  }, [token]);

  async function accept() {
    setBusy(true);
    try {
      const r = await api.acceptInvite(token);
      navigate(`/apps/${r.appId}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Page title="Invite" back="/">
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !info ? (
        <Spinner />
      ) : (
        <div className="mx-auto max-w-sm space-y-6 py-8 text-center">
          <div className="flex justify-center">
            <AppIcon app={info.app} size={88} />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold">{info.app.name}</h2>
            <p className="text-muted">
              {info.invitedBy} invited you {info.role === "admin" ? "to help run this app" : "to use this app"}.
            </p>
          </div>
          {info.alreadyIn ? (
            <button className={buttonClass} onClick={() => navigate(`/apps/${info.app.id}`, { replace: true })}>
              You're already in. Open it
            </button>
          ) : info.usable ? (
            <div className="space-y-3">
              <button className={`${buttonClass} w-full justify-center py-3`} disabled={busy} onClick={accept}>
                {busy ? "Joining…" : `Join ${info.app.name}`}
              </button>
              <a href={`euclid://invite/${token}`} className="block text-sm text-muted underline">
                Open in the {NAME} iPhone app
              </a>
            </div>
          ) : (
            <Notice>{info.reason}</Notice>
          )}
        </div>
      )}
    </Page>
  );
}
