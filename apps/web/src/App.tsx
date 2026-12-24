import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type Account as AccountType } from "./api";
import { Notice, Spinner } from "./components";
import { Account } from "./pages/Account";
import { Library } from "./pages/Library";
import { Login } from "./pages/Login";
import { Manage } from "./pages/Manage";
import { Runner } from "./pages/Runner";
import { match, navigate, usePath } from "./router";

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
        <Notice tone="error">Couldn't reach Euclid: {error}</Notice>
      </div>
    );
  }
  if (account === undefined) return <Spinner />;
  if (account === null) return <Login onSignedIn={loadAccount} />;

  let m: Record<string, string> | null;
  // /develop is the page's old address.
  if ((m = match("/apps/:id/manage", path) ?? match("/apps/:id/develop", path))) return <Manage appId={m.id!} />;
  if ((m = match("/apps/:id/preview/:dep", path))) return <Runner key={path} appId={m.id!} account={account} previewDeploymentId={m.dep} />;
  if ((m = match("/apps/:id", path))) return <Runner key={path} appId={m.id!} account={account} />;
  if (path === "/account")
    return (
      <Account
        account={account}
        onSignedOut={() => {
          setAccount(null);
          navigate("/", { replace: true });
        }}
      />
    );
  return <Library />;
}
