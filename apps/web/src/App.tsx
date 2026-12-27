import { NAME } from "./brand";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { usePath } from "./router";
import { api, ApiError, type Account as AccountType } from "./api";

// The site's front, for people who haven't signed in. Loads apart from the shell.
const landing = () => import("./pages/Landing");
const Landing = lazy(landing);
const Download = lazy(() => import("./pages/Download"));
const Legal = lazy(() => import("./pages/Legal"));
const site = () => import("./Site");
const Site = lazy(site);

/** Pages anyone can open, signed in or not. */
const isDownload = (path: string) => path === "/download/iphone" || path === "/download/mac";
const isLegal = (path: string) => path === "/privacy" || path === "/terms";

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
void (visitor && location.pathname === "/" ? landing() : site());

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

  if (isDownload(path) || isLegal(path) || path === "/landing" || (path === "/" && (account === null || (account === undefined && visitor))))
    return <Suspense fallback={<Starting />}>{isDownload(path) ? <Download /> : isLegal(path) ? <Legal /> : <Landing />}</Suspense>;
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
