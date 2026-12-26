import { NAME } from "./brand";
import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Account as AccountType } from "./api";
import { Notice, Spinner } from "./components";
import { Account } from "./pages/Account";
import { Apps } from "./pages/Apps";
import { Docs } from "./pages/Docs";
import { Home } from "./pages/Home";
import { Invite } from "./pages/Invite";
import { Login } from "./pages/Login";
import { Manage } from "./pages/Manage";
import { Start } from "./pages/Start";
import { Runner } from "./pages/Runner";
import { People } from "./pages/PeoplePage";
import { FriendLink, Profile } from "./pages/Profile";
import { Requests } from "./pages/Requests";
import { Drafts, Problems } from "./pages/Workbench";
import { YourName } from "./pages/YourName";
import { Mark, useWorkspace, Workspace, WorkspaceProvider } from "./shell";
import { Link, match, navigate, usePath } from "./router";

// The editor pulls in Monaco (several MB), so it loads only when opened.
const CodeEditor = lazy(() => import("./pages/CodeEditor"));
// The site's front, for people who haven't signed in. Loads apart from the shell.
const landing = () => import("./pages/Landing");
const Landing = lazy(landing);
const Download = lazy(() => import("./pages/Download"));

/** Pages anyone can open, signed in or not. */
const isDownload = (path: string) => path === "/download/iphone" || path === "/download/mac";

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
if (visitor && location.pathname === "/") void landing(); // start fetching it before the first render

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

  if (isDownload(path) || path === "/landing" || (path === "/" && (account === null || (account === undefined && visitor))))
    return <Suspense fallback={<Starting />}>{isDownload(path) ? <Download /> : <Landing />}</Suspense>;
  if (error) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Notice tone="error">Couldn't reach {NAME}: {error}</Notice>
      </div>
    );
  }
  if (account === undefined) return <Starting />;
  if (account === null && path === "/start")
    return (
      <div className="h-full overflow-y-auto bg-canvas">
        <div className="mx-auto max-w-[720px] px-5 pt-6 sm:px-8">
          <Mark size={24} />
        </div>
        <Start account={null} onSignedIn={loadAccount} />
      </div>
    );
  if (account === null && (path === "/docs" || path.startsWith("/docs/")))
    return (
      <PublicFrame>
        <Docs page={match("/docs/:page", path)?.page} />
      </PublicFrame>
    );
  if (account === null) return <Login onSignedIn={loadAccount} />;
  if (!account.displayName?.trim()) return <YourName onSaved={setAccount} />;

  // Signed in: the address people came through isn't a page any more.
  if (path === "/signin") navigate("/", { replace: true });

  return (
    <WorkspaceProvider account={account} setAccount={setAccount}>
      {/* Keyed by path: a page that crashed recovers as soon as you go somewhere else. */}
      <PageBoundary key={path}>
        <Routes path={path} account={account} onSignedOut={() => {
          setAccount(null);
          navigate("/", { replace: true });
        }} />
      </PageBoundary>
    </WorkspaceProvider>
  );
}

function Routes({ path, account, onSignedOut }: { path: string; account: AccountType; onSignedOut: () => void }) {
  let m: Record<string, string> | null;
  if ((m = match("/apps/:id/code", path))) {
    const version = Number(new URLSearchParams(location.search).get("version")) || undefined;
    return (
      <Suspense fallback={<Spinner label="Loading the editor" />}>
        <CodeEditor key={`${m.id}-${version}`} appId={m.id!} versionNumber={version} />
      </Suspense>
    );
  }
  // /develop is the page's old address.
  if ((m = match("/apps/:id/manage", path) ?? match("/apps/:id/develop", path)))
    return (
      <Workspace>
        <Manage appId={m.id!} />
      </Workspace>
    );
  if ((m = match("/invite/:token", path))) return <Invite by={{ token: m.token! }} />;
  if ((m = match("/join/:code", path))) return <Invite by={{ code: m.code! }} />;
  if ((m = match("/apps/:id/preview/:dep", path))) return <Runner key={path} appId={m.id!} account={account} previewDeploymentId={m.dep} />;
  if ((m = match("/apps/:id", path))) return <Runner key={path} appId={m.id!} account={account} />;
  if (path === "/account")
    return (
      <Workspace>
        <Account onSignedOut={onSignedOut} />
      </Workspace>
    );
  if (path === "/start") return <StartPage account={account} />;
  if (path === "/apps") return <Apps />;
  if (path === "/docs") return <Docs />;
  if ((m = match("/docs/:page", path))) return <Docs page={m.page} />;
  // /studio is the Requests page's old address.
  if (path === "/requests" || path === "/studio") return <Requests />;
  if (path === "/people") return <People />;
  if ((m = match("/people/:id", path))) return <Profile id={m.id!} />;
  if ((m = match("/friend/:token", path))) return <FriendLink token={m.token!} />;
  if (path === "/drafts") return <Drafts />;
  if (path === "/problems") return <Problems />;
  return <Home />;
}

/** The docs before signing in: the site's name and the way in, instead of the shell's sidebar. */
function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <main className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto flex h-[64px] max-w-[1180px] items-center gap-6 px-5 text-[15px] font-semibold sm:px-9">
        <span className="mr-auto"><Mark size={24} /></span>
        <Link to="/start" className="hover:underline">Make an app</Link>
        <Link to="/signin" className="hover:underline">Sign in</Link>
      </div>
      {children}
    </main>
  );
}

function StartPage({ account }: { account: AccountType }) {
  const { uploadApp } = useWorkspace();
  return (
    <Workspace>
      <Start account={account} onSignedIn={() => {}} onUpload={uploadApp} />
    </Workspace>
  );
}

/** If a page throws while rendering, show that instead of a blank window, with a way out. */
class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    console.error(error);
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-md space-y-4 p-8 text-center">
        <h1 className="text-xl font-extrabold">This page hit a problem</h1>
        <p className="text-sm text-muted">{this.state.error.message}</p>
        <div className="flex justify-center gap-2">
          <button onClick={() => location.reload()} className="h-10 rounded-xl bg-brand px-5 font-semibold text-white">Reload</button>
          <button onClick={() => navigate("/")} className="h-10 rounded-xl px-5 font-semibold ring-1 ring-line">Home</button>
        </div>
      </div>
    );
  }
}

