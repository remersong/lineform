// Everything past the front page: the signed-in site, and the pages visitors open from it. App.tsx loads it separately, so
// the landing page doesn't wait for it.
import { Component, lazy, Suspense, type ReactNode } from "react";
import type { Account as AccountType } from "./api";
import { Spinner } from "./components";
import { Account } from "./pages/Account";
import { Apps } from "./pages/Apps";
import { Connect } from "./pages/Connect";
import { Docs } from "./pages/Docs";
import { Home } from "./pages/Home";
import { Invite } from "./pages/Invite";
import { Login } from "./pages/Login";
import { Manage } from "./pages/Manage";
import { Start } from "./pages/Start";
import { Runner } from "./pages/Runner";
import { People } from "./pages/PeoplePage";
import { FriendLink, Profile } from "./pages/Profile";
import { CopyApp } from "./pages/Copy";
import { Requests } from "./pages/Requests";
import { Drafts, Problems } from "./pages/Workbench";
import { YourAge } from "./pages/YourAge";
import { YourName } from "./pages/YourName";
import { Mark, useWorkspace, Workspace, WorkspaceProvider } from "./shell";
import { Link, match, navigate } from "./router";

// The editor pulls in Monaco (several MB), so it loads only when opened.
const CodeEditor = lazy(() => import("./pages/CodeEditor"));
const LivePage = lazy(() => import("./pages/LivePage"));

/** /start/<ai> is /start with that AI open. Only copy and paste is a page of its own. */
const pageKey = (path: string) => (path.startsWith("/start/") && path !== "/start/paste" ? "/start" : path);

export default function Site({ path, account, setAccount, loadAccount }: { path: string; account: AccountType | null; setAccount: (a: AccountType | null) => void; loadAccount: () => void }) {
  const start = path === "/start" ? {} : match("/start/:ai", path);
  if (account === null && start)
    return (
      <div className="h-full overflow-x-hidden overflow-y-auto bg-canvas">
        <div className="mx-auto flex h-[68px] max-w-[1200px] items-center gap-6 px-5 text-[15px] font-semibold sm:px-9">
          <span className="mr-auto"><Mark size={26} /></span>
          <Link to="/docs" className="hover:underline max-sm:hidden">Docs</Link>
          <Link to="/signin" className="hover:underline">Sign in</Link>
        </div>
        <Start key={pageKey(path)} ai={(start as { ai?: string }).ai} account={null} onSignedIn={loadAccount} />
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
  if (account.ageGroup === null) return <YourAge onSaved={setAccount} onClosed={() => (navigate("/", { replace: true }), setAccount(null))} />;

  // Signed in: the address people came through isn't a page any more.
  if (path === "/signin") navigate("/", { replace: true });

  return (
    <WorkspaceProvider account={account} setAccount={setAccount}>
      {/* Keyed by path: a page that crashed recovers as soon as you go somewhere else. */}
      <PageBoundary key={pageKey(path)}>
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
  if ((m = match("/connect/:code", path))) return <Connect code={m.code!} account={account} />;
  if ((m = match("/invite/:token", path))) return <Invite by={{ token: m.token! }} />;
  if ((m = match("/copy/:token", path))) return <CopyApp token={m.token!} />;
  if ((m = match("/join/:code", path))) return <Invite by={{ code: m.code! }} />;
  if ((m = match("/apps/:id/preview/:dep", path))) return <Runner key={path} appId={m.id!} account={account} previewDeploymentId={m.dep} />;
  if ((m = match("/apps/:id/live", path)))
    return (
      <Suspense fallback={<Spinner label="Opening the preview" />}>
        <LivePage key={path} appId={m.id!} account={account} />
      </Suspense>
    );
  if ((m = match("/apps/:id", path))) return <Runner key={path} appId={m.id!} account={account} />;
  if (path === "/account")
    return (
      <Workspace>
        <Account onSignedOut={onSignedOut} />
      </Workspace>
    );
  if (path === "/start") return <StartPage account={account} />;
  if ((m = match("/start/:ai", path))) return <StartPage ai={m.ai} account={account} />;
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
    <div className="flex h-full flex-col bg-canvas">
      <div className="mx-auto flex h-[60px] w-full max-w-[1180px] shrink-0 items-center gap-6 px-5 text-[15px] font-semibold sm:px-9">
        <span className="mr-auto"><Mark size={24} /></span>
        <Link to="/start" className="hover:underline">Make an app</Link>
        <Link to="/signin" className="hover:underline">Sign in</Link>
      </div>
      <main className="min-h-0 flex-1 overflow-y-auto border-t border-line">{children}</main>
    </div>
  );
}

function StartPage({ account, ai }: { account: AccountType; ai?: string }) {
  const { uploadApp } = useWorkspace();
  return (
    <Workspace>
      <Start ai={ai} account={account} onSignedIn={() => {}} onUpload={uploadApp} />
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

