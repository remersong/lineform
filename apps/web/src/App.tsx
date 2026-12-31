import { NAME } from "./brand";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { usePath } from "./router";
import { api, ApiError, type Account as AccountType } from "./api";

// The site's front, for people who haven't signed in. Loads apart from the shell.
const landing = () => import("./pages/Landing");
const Landing = lazy(landing);
const Demo = lazy(() => import("./pages/Demo"));
const Developers = lazy(() => import("./pages/Developers"));
const Download = lazy(() => import("./pages/Download"));
const Legal = lazy(() => import("./pages/Legal"));
/** Apps opened from a link, without an account (ADR-047). */
const Guest = lazy(() => import("./pages/Guest"));
const guestToken = location.pathname.match(/^\/g\/([\w-]+)$/)?.[1];
const site = () => import("./Site");
const Site = lazy(site);

/** Pages anyone can open, signed in or not. */
const OPEN: Record<string, typeof Landing> = { "/landing": Landing, "/demo": Demo, "/developers": Developers, "/download/iphone": Download, "/download/mac": Download, "/privacy": Legal, "/terms": Legal, "/support": Legal };

/** Whether someone was signed in here last time, so a visitor gets the landing page at once instead of after asking the server. */
const SIGNED_IN = "lineform.signed-in";
const remembered = () => {
  try {
    return localStorage.getItem(SIGNED_IN) === "1";
  } catch {
    return false;
  }
};
const remember = (yes: boolean) => {
  try {
    if (yes) localStorage.setItem(SIGNED_IN, "1");
    else localStorage.removeItem(SIGNED_IN);
  } catch {}
};
const visitor = !remembered();
// Start fetching the right part before the first render.
if (!OPEN[location.pathname] && !guestToken) void (visitor && location.pathname === "/" ? landing() : site());

/** While the site finds out who's here: the logo drawing itself, which index.html has up already, so it carries on without a jump. */
function Starting() {
  useLayoutEffect(() => {
    const logo = document.getElementById("starting");
    if (logo) logo.hidden = false;
    return () => {
      if (logo) logo.hidden = true;
    };
  }, []);
  return null;
}

export function App() {
  // Whoever is signed in here doesn't matter: a link opens the same for everyone.
  return guestToken ? <Suspense fallback={<Starting />}><Guest token={guestToken} /></Suspense> : <Shell />;
}

function Shell() {
  const path = usePath();
  const [account, setAccount] = useState<AccountType | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const loadAccount = useCallback(() => {
    api.me().then(setAccount, (e: Error) => {
      if (e instanceof ApiError && e.status === 401) setAccount(null);
      else setError(e.message);
    });
  }, []);

  useEffect(loadAccount, [loadAccount]);
  useEffect(() => {
    if (account !== undefined) remember(account !== null);
  }, [account]);

  const Open = OPEN[path] ?? (path === "/" && (account === null || (account === undefined && visitor)) ? Landing : null);
  if (Open) return <Suspense fallback={<Starting />}><Open /></Suspense>;
  if (error) {
    return (
      <div className="mx-auto max-w-md p-6">
        <p role="alert">Couldn't reach {NAME}: {error}</p>
      </div>
    );
  }
  if (account === undefined) return <Starting />;
  return (
    <Suspense fallback={<Starting />}>
      <Site path={path} account={account} setAccount={setAccount} loadAccount={loadAccount} />
    </Suspense>
  );
}
