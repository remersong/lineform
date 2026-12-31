import { useEffect, useState } from "react";
import { api, type CopyInfo } from "../api";
import { AgeLine, AppIcon, buttonClass, Notice, Page, PrivacyLines, Spinner } from "../components";
import { navigate } from "../router";

/** /copy/<token>: your own copy of an app someone made (ADR-053). They aren't in it, and aren't told. */
export function CopyApp({ token }: { token: string }) {
  const [info, setInfo] = useState<CopyInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.copyInfo(token).then(setInfo, (e: Error) => setError(e.message));
  }, [token]);

  const take = () => {
    setBusy(true);
    setError(null);
    api.takeCopy(token).then((app) => navigate(`/apps/${app.id}`, { replace: true }), (e: Error) => (setError(e.message), setBusy(false)));
  };

  return (
    <Page title="Your own copy" back="/">
      {error && <Notice tone="error">{error}</Notice>}
      {!info ? (
        !error && <Spinner />
      ) : (
        <div className="mx-auto max-w-sm space-y-6 py-8 text-center">
          <div className="flex justify-center"><AppIcon app={info.app} size={88} /></div>
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold text-balance">{info.app.name}</h2>
            <p className="text-muted">{info.from} made this, and you can have your own copy.</p>
            <AgeLine app={info} />
          </div>
          <PrivacyLines lines={info.privacy} />
          {info.needsKeys.length > 0 && <p className="text-[13.5px] text-muted">Some of it needs keys of your own ({info.needsKeys.join(", ")}). You add them on the app's page.</p>}
          {info.blocked ? (
            <Notice>{info.ageRating ? `${info.app.name} is for people ${info.ageRating} and over.` : `${info.app.name} isn't open to people under 18 until its maker says what's in it.`}</Notice>
          ) : (
            <button className={`${buttonClass} w-full justify-center py-3`} disabled={busy} onClick={take}>{busy ? "Getting it…" : "Get my own copy"}</button>
          )}
        </div>
      )}
    </Page>
  );
}
