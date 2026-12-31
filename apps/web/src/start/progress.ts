// Where someone is in the walkthrough. What happens in Lineform (signing in, connecting, drafts, going live) is looked up, so
// those steps tick themselves; the rest is remembered in this browser.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Account, type App, type Deployment } from "../api";
import { buildDeployment } from "../build/client";
import { useTicker } from "../build/ticker";
import { navigate, useSearch } from "../router";

export type PathId = "codex" | "claude-code" | "grok" | "mcp" | "paste";
export const isPath = (ai?: string): ai is PathId => ai === "codex" || ai === "claude-code" || ai === "grok" || ai === "mcp" || ai === "paste";
export type Saved = {
  path: PathId | null;
  idea: string;
  /** How it should look, if they said. */
  looks: string;
  /** Steps ticked by hand. */
  done: string[];
  /** When this app was started, and the apps there were then: a newer one is the app being made. */
  startedAt: string;
  before: string[] | null;
  appId: string | null;
  /** The person picked this app to change, rather than making a new one. */
  existing: boolean;
  /** The newest version when they pressed Try it: a later one is their change. */
  tried: number | null;
  /** They reached the end, so "New app" starts over instead of coming back to it. */
  finished: boolean;
  /** AIs that are set up already. Kept from one app to the next. */
  setUp: PathId[];
};

const KEY = "lineform.start";
const fresh = (): Saved => ({ path: null, idea: "", looks: "", done: [], startedAt: new Date().toISOString(), before: null, appId: null, existing: false, tried: null, finished: false, setUp: [] });
/** A clean start on another app, with the AI they used last. */
const another = (s: Saved): Saved => ({ ...fresh(), path: s.path, setUp: s.setUp });

/** What the address asks for: ?new for another app, ?app= to change one, and at /start/<ai> that AI's steps. */
function asked(s: Saved, search: string, ai: PathId | null): Saved {
  const q = new URLSearchParams(search);
  if (q.has("new") && (s.finished || s.existing)) s = another(s);
  const app = q.get("app");
  if (app && (app !== s.appId || !s.existing)) s = { ...another(s), appId: app, existing: true };
  if (ai && ai !== s.path) s = { ...s, path: ai };
  return s;
}

/** Start.tsx is mounted again for each address, so the AI never changes under this. */
export function useSaved(ai: PathId | null) {
  const search = useSearch();
  const [saved, set] = useState<Saved>(() => {
    let s = fresh();
    try {
      s = { ...s, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>) };
    } catch {}
    return asked(s, search, ai);
  });
  // Also when it changes with this page already open.
  useEffect(() => {
    if (!search) return;
    set((s) => asked(s, search, ai));
    navigate(location.pathname, { replace: true });
  }, [search, ai]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {}
  }, [saved]);
  const update = useCallback((patch: Partial<Saved>) => set((s) => ({ ...s, ...patch })), []);
  const reset = useCallback(() => set(another), []);
  return { saved, update, reset };
}

export type Progress = {
  /** The helper or the connector has signed in. */
  connected: boolean;
  app: App | null;
  /** Newest first, without the template a connector starts from. */
  versions: Deployment[];
  building: string | null;
  refresh: () => void;
};

export function useProgress(account: Account | null, saved: Saved, update: (p: Partial<Saved>) => void): Progress {
  const [connected, setConnected] = useState(false);
  const [app, setApp] = useState<App | null>(null);
  const [versions, setVersions] = useState<Deployment[]>([]);
  const [building, setBuilding] = useState<string | null>(null);
  const attempted = useRef(new Set<string>());
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (!account || (!saved.path && !saved.existing) || busy.current) return;
    busy.current = true;
    try {
      const [{ tokens }, { owned, shared }] = await Promise.all([api.tokens(), api.apps()]);
      const recent = (t: (typeof tokens)[number]) => t.createdAt >= saved.startedAt || (t.lastUsedAt ?? "") >= saved.startedAt;
      // A connector's sign-in is named after the AI. Codex's lasts from one app to the next; its helper's has to be a recent one.
      const codex = (t: (typeof tokens)[number]) => t.kind === "mcp" && /codex|chatgpt|openai/i.test(t.label ?? "");
      setConnected(tokens.some((t) => (saved.path === "mcp" ? t.kind === "mcp" && !codex(t) : (saved.path === "codex" && codex(t)) || ((t.kind === "cli" || saved.path === "grok") && recent(t)))));

      if (!saved.before && !saved.existing) return update({ before: owned.map((a) => a.id) });
      const mine = [...owned, ...shared].filter((a) => a.role !== "member");
      const current = mine.find((a) => a.id === saved.appId) ?? (saved.existing ? undefined : owned.find((a) => !saved.before!.includes(a.id)));
      setApp(current ?? null);
      if ((current?.id ?? null) !== saved.appId) update({ appId: current?.id ?? null });
      if (!current) return setVersions([]);

      const all = await api.deployments(current.id);
      setVersions(all.filter((d) => d.message !== "Template"));
      const newest = all[0];
      if (newest?.status === "source_only" && !attempted.current.has(newest.id)) {
        attempted.current.add(newest.id);
        setBuilding(newest.id);
        await buildDeployment(newest.id, () => {}).catch(() => attempted.current.delete(newest.id)); // the next look tries again
        setBuilding(null);
        setVersions((await api.deployments(current.id)).filter((d) => d.message !== "Template"));
      }
    } catch {
      // Offline or signed out for a moment: the next look tries again.
    } finally {
      busy.current = false;
    }
  }, [account, saved.path, saved.startedAt, saved.before, saved.appId, saved.existing, update]);

  useEffect(() => void refresh(), [refresh]);
  useTicker(() => void refresh(), 4000, saved.path === "mcp" || saved.path === "codex" || saved.path === "grok");
  return { connected, app, versions, building, refresh: () => void refresh() };
}
