// What an AI just made, as it gets here. AIs that work through Lineform's connector can't build anything themselves (ADR-017), so with this page open, it's
// built here and there's nothing to go and find.
import { useEffect, useRef, useState } from "react";
import { api, isAdmin, type App } from "../api";
import { buildDeployment } from "../build/client";
import { useTicker } from "../build/ticker";
import { AppIcon } from "../icon";
import { Link } from "../router";
import { STARTED_AS } from "../shell";
import { primary } from "./parts";
import type { Connected } from "./ais";

const RECENT = 3 * 36e5;

export function useArrivals(signedIn: boolean) {
  const [connected, setConnected] = useState<Connected>({ codex: false, claude: false });
  const [app, setApp] = useState<App | null>(null);
  const attempted = useRef(new Set<string>());
  const busy = useRef(false);
  async function look() {
    if (!signedIn || busy.current) return;
    busy.current = true;
    try {
      const [{ tokens }, { owned, shared }] = await Promise.all([api.tokens(), api.apps()]);
      // A connector's sign-in is named after the AI that made it.
      const codex = (label: string | null) => /codex|chatgpt|openai/i.test(label ?? "");
      const connectors = tokens.filter((t) => t.kind === "mcp");
      setConnected({ codex: connectors.some((t) => codex(t.label)), claude: connectors.some((t) => /claude/i.test(t.label ?? "")) });
      const at = (a: App) => Date.parse(a.pendingDeployment!.createdAt);
      const newest = [...owned, ...shared].filter((a) => isAdmin(a.role) && a.pendingDeployment && a.pendingDeployment.createdVia !== "web" && at(a) > Date.now() - RECENT).sort((a, b) => at(b) - at(a))[0];
      setApp(newest ?? null);
      const d = newest?.pendingDeployment;
      if (d && d.status === "source_only" && d.message !== STARTED_AS && !attempted.current.has(d.id)) {
        attempted.current.add(d.id);
        await buildDeployment(d.id, () => {}).catch(() => attempted.current.delete(d.id)); // the next look tries again
        busy.current = false;
        return await look();
      }
    } catch {
      // Offline or signed out for a moment: the next look tries again.
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => void look(), [signedIn]);
  useTicker(() => void look(), 5000, true);
  return { connected, app };
}

export function Arrival({ app }: { app: App }) {
  const d = app.pendingDeployment!;
  const writing = d.message === STARTED_AS;
  const says = writing ? "Your AI started this app and is writing it" : d.status === "ready" ? `Version ${d.number} is ready to try` : d.status === "failed" ? `Version ${d.number} didn't build. Ask your AI to fix it.` : `Building version ${d.number}. Keep this page open.`;
  return (
    <div role="status" className="sticky bottom-4 z-20 mx-auto mt-8 flex w-fit max-w-full items-center gap-3.5 rounded-[18px] bg-menu py-3 pr-3.5 pl-4 shadow-[0_0_0_1px_var(--line),0_12px_40px_rgba(0,0,0,.18)]">
      <AppIcon app={app} size={40} />
      <p className="min-w-0 pr-2 leading-snug"><b className="block truncate">{app.name}</b><span className="text-[15px] text-muted">{says}</span></p>
      {d.status === "ready" && !writing && <Link to={`/apps/${app.id}/preview/${d.id}`} className={primary}>Open it</Link>}
    </div>
  );
}
