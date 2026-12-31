// The app map (ADR-040): what an app is made of, on its page, and the messages to give an AI to change it.
import { SERVER_FILE } from "@lineform/contracts";
import { useEffect, useState, type ReactNode } from "react";
import { plain, whoSees } from "../access";
import { api, type App, type Deployment } from "../api";
import { NAME } from "../brand";
import { subtleButtonClass } from "../components";
import { Link } from "../router";
import { claudeCodeLink, codexMessage, computerMessage, connectorMessage } from "../start/messages";
import { CopyButton } from "../start/parts";

export function AppMap({ app, deployments }: { app: App; deployments: Deployment[] }) {
  const version = deployments.find((d) => d.live) ?? deployments.find((d) => d.status === "ready") ?? deployments[0];
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [people, setPeople] = useState<number | null>(null);
  const [server, setServer] = useState(false);

  useEffect(() => {
    api.dataCollections(app.id, "prod").then((r) => setCounts(Object.fromEntries(r.collections.map((c) => [c.name, c.count]))), () => {});
    api.members(app.id).then((r) => setPeople(r.members.length), () => {});
  }, [app.id]);
  const versionId = version?.id;
  useEffect(() => {
    if (versionId) api.deployment(versionId).then((d) => setServer(!!d.files?.some((f) => f.path === SERVER_FILE)), () => {});
  }, [versionId, version?.status]);

  if (!version?.manifest) return null;
  const m = version.manifest;
  const collections = Object.entries(m.collections);
  const outside = [...(m.connects ?? []).map((h) => h.replace(/^\*\./, "")), ...Object.keys(m.services ?? {})];

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium text-muted">How it works</h2>
      <dl className="divide-y divide-line rounded-2xl border border-line text-[14.5px]">
        <Row name="Saves">
          {collections.length === 0 && "Nothing"}
          <ul className="space-y-1.5">
            {collections.map(([name, rule]) => (
              <li key={name} className="flex flex-wrap justify-between gap-x-4">
                <span className="font-semibold">{plain(name)} <span className="font-normal text-muted">{(counts[name] ?? 0).toLocaleString()}</span></span>
                <span className="text-muted">{whoSees(rule, m)}</span>
              </li>
            ))}
          </ul>
          {collections.some(([, r]) => r.access === "private" || r.access === "sent") && <p className="mt-2 text-[13px] text-muted">You see only what the app shows you, even as its owner.</p>}
        </Row>
        <Row name="Used by">{people === null ? "…" : people === 1 ? "Just you" : `${people} people`}</Row>
        <Row name="Server">{server ? "Has code of its own that runs on our side" : "None. The app talks to its database directly"}</Row>
        <Row name="Connects to">{outside.length ? outside.join(", ") : `Nothing outside ${NAME}`}</Row>
        <Row name="Version">{version.number}, {version.live ? "live" : "not live yet"}{version.message ? `: ${version.message}` : ""}</Row>
      </dl>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Change it with AI</h3>
        <p className="text-sm text-muted">Copy a message, add what you want to change, and send it. It works in a new chat, and with a different AI than before.</p>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={`${codexMessage("", app)}\n\nWhat I want to change:\n`}>For Codex</CopyButton>
          <CopyButton text={`${computerMessage("", app)}\n\nWhat I want to change:\n`}>For Claude Code</CopyButton>
          <a href={claudeCodeLink(`${computerMessage("", app)}\n\nWhat I want to change:\n`)} className={`${subtleButtonClass} max-sm:hidden`}>Open in Claude Code</a>
          <CopyButton text={`${connectorMessage("", app)} What I want to change:\n`}>For Claude chat</CopyButton>
          <Link to={`/start?app=${app.id}`} className={subtleButtonClass}>Show me the steps</Link>
        </div>
      </div>
    </section>
  );
}

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[110px_minmax(0,1fr)]">
    <dt className="text-muted">{name}</dt>
    <dd className="min-w-0">{children}</dd>
  </div>
);
