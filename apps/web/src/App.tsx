import { NAME } from "./brand";
import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Account as AccountType } from "./api";
import { Notice, Spinner } from "./components";
import { Account } from "./pages/Account";
import { Apps } from "./pages/Apps";
import { Docs } from "./pages/Docs";
import { Home } from "./pages/Home";
import { Invite } from "./pages/Invite";
import { Login } from "./pages/Login";
import { Manage } from "./pages/Manage";
import { Runner } from "./pages/Runner";
import { People } from "./pages/PeoplePage";
import { FriendLink, Profile } from "./pages/Profile";
import { Requests } from "./pages/Requests";
import { Drafts, Problems } from "./pages/Workbench";
import { YourName } from "./pages/YourName";
import { Workspace, WorkspaceProvider } from "./shell";
import { match, navigate, usePath } from "./router";

// The editor pulls in Monaco (several MB), so it loads only when opened.
const CodeEditor = lazy(() => import("./pages/CodeEditor"));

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

  if (error) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Notice tone="error">Couldn't reach {NAME}: {error}</Notice>
      </div>
    );
  }
  if (account === undefined) return <Spinner />;
  if (account === null) return <Login onSignedIn={loadAccount} />;
  if (!account.displayName?.trim()) return <YourName onSaved={setAccount} />;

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

