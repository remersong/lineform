import { NAME } from "../brand";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type InviteInfo, type InviteRef } from "../api";
import { AgeLine, AppIcon, buttonClass, Notice, Page, PrivacyLines, Spinner, Switch } from "../components";
import { navigate } from "../router";

/**
 * /invite/<token> or /join/<code>: who invited you to what, and Join. In a "connections" app, a switch
 * says whether you'll share with each other, and it works for people who already have the app too. If the invite needs approval, joining asks instead. (Signed-out visitors sign in first.)
 */
export function Invite({ by }: { by: InviteRef }) {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [connectUs, setConnectUs] = useState(true);
  const [connectWith, setConnectWith] = useState<string[]>([]);
  const key = "token" in by ? by.token : by.code;

  useEffect(() => {
    api.invite(by).then(
      (i) => {
        setInfo(i);
        setConnectWith(i.connectChoices?.map((p) => p.id) ?? []);
      },
      (e: Error) => setError(e.message),
    );
  }, [key]);

  async function accept() {
    setBusy(true);
    try {
      const r = await api.acceptInvite(by, { ...(info?.connectUs && { connectUs }), ...(info?.connectChoices && { connectWith }) });
      if (r.pending) {
        setAsked(true);
        setBusy(false);
      } else navigate(`/apps/${r.appId}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const toggle = (id: string) => setConnectWith((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const where = info?.space ? `${info.space} in ${info.app.name}` : info?.app.name;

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
            <h2 className="text-2xl font-semibold">{where}</h2>
            <p className="text-muted">
              {info.invitedBy} invited you {info.role === "admin" ? "to help run this app" : "to use this app"}.
            </p>
            <AgeLine app={info} />
          </div>
          {asked ? (
            <Notice>You've asked to join. You'll find {info.app.name} in your apps once someone lets you in.</Notice>
          ) : info.alreadyIn && info.connectUs && info.usable ? (
            <div className="space-y-3">
              <p className="text-[14.5px]">You already have {info.app.name}. Share with {info.invitedBy} to see each other's things in it?</p>
              <button className={`${buttonClass} w-full justify-center py-3`} disabled={busy} onClick={accept}>
                Share with {info.invitedBy}
              </button>
              <button className="text-sm text-muted underline" onClick={() => navigate(`/apps/${info.app.id}`, { replace: true })}>
                Just open it
              </button>
            </div>
          ) : info.alreadyIn ? (
            <button className={buttonClass} onClick={() => navigate(`/apps/${info.app.id}`, { replace: true })}>
              You're already in. Open it
            </button>
          ) : info.blocked ? (
            <Notice>{info.ageRating ? `${info.app.name} is for people ${info.ageRating} and over.` : `${info.app.name} isn't open to people under 18 until its maker says what's in it.`}</Notice>
          ) : info.usable ? (
            <div className="space-y-3">
              <PrivacyLines lines={info.privacy.lines} />
              {info.connectChoices && info.connectChoices.length > 0 && (
                <div className="rounded-2xl bg-tile p-3 text-left ring-1 ring-line">
                  <p className="px-1 pb-2 text-[13.5px] text-muted">You'll share with {info.invitedBy}. Also share with:</p>
                  {info.connectChoices.map((p) => {
                    const on = connectWith.includes(p.id);
                    return (
                      <button key={p.id} onClick={() => toggle(p.id)} className="flex w-full items-center gap-3 rounded-xl px-1 py-1.5 text-left">
                        <span className={`grid size-5 place-items-center rounded-md ${on ? "bg-brand text-white" : "ring-2 ring-line"}`}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                        <span className="font-medium">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {info.connectUs && (
                <label className="flex items-center gap-3 rounded-2xl bg-tile p-3.5 text-left ring-1 ring-line">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">Share with {info.invitedBy}</span>
                    <span className="block text-[13px] text-muted">{connectUs ? `You'll see each other's things in ${info.app.name}.` : "You can still ask to share later, in the app."}</span>
                  </span>
                  <Switch checked={connectUs} onChange={setConnectUs} label={`Share with ${info.invitedBy}`} />
                </label>
              )}
              <button className={`${buttonClass} w-full justify-center py-3`} disabled={busy} onClick={accept}>
                {busy ? "Joining…" : info.needsApproval ? `Ask to join ${info.app.name}` : `Join ${info.app.name}`}
              </button>
              {info.needsApproval && <p className="text-[13px] text-muted">Someone in {info.app.name} lets you in. They'll see your name.</p>}
              {"token" in by && (
                <a href={`lineform://invite/${by.token}`} className="block text-sm text-muted underline">
                  Open in the {NAME} iPhone app
                </a>
              )}
            </div>
          ) : (
            <Notice>{info.reason}</Notice>
          )}
        </div>
      )}
    </Page>
  );
}
