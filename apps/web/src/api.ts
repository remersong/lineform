// The shell's client for the Euclid API. Same origin, so the session cookie authenticates every call.
import type { Capabilities, FileEntry, Manifest } from "@euclid/contracts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: string[],
  ) {
    super(message);
  }
}

async function req<T>(method: string, path: string, body?: unknown, raw?: BodyInit): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (res.status === 204 || res.status === 202) return undefined as T;
  const json = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: string[] } } | null;
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "http_error", json?.error?.message ?? `HTTP ${res.status}`, json?.error?.details);
  return json as T;
}

export type Role = "owner" | "admin" | "member";
export type Account = { id: string; email: string; displayName: string | null };
export type App = {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  color: string | null;
  role: Role;
  liveDeploymentId: string | null;
  liveDeploymentNumber: number | null;
  /** What the live version connects to (shown to everyone who uses it). */
  capabilities: Capabilities;
  ownerId: string;
  /** Who made it ("From Alex"), or null for an org. */
  ownerName: string | null;
  /** The icon maker's design (ADR-030), or null for the default icon. */
  iconDesign?: unknown;
  /** The live version has a library card (ADR-029). */
  hasCard?: boolean;
  /** What changed in the live version, in its maker's words (not the first version, and only if they wrote one). */
  liveNote?: { message: string; since: string } | null;
  /** A never-live version newer than every version that was ever live (the API decides); null for members. */
  pendingDeployment: { id: string; number: number; status: Deployment["status"]; message: string | null; createdVia: string; createdAt: string } | null;
};
export type Deployment = {
  id: string;
  number: number;
  status: "source_only" | "ready" | "failed";
  message: string | null;
  createdVia: string;
  createdAt: string;
  live: boolean;
  wasLive: boolean;
  manifest: Manifest | null;
};
export type Launch = {
  deployment: { id: string; number: number };
  /** Apps with "sharing": "spaces" (ADR-033): the space this session is in. */
  space?: { id: string; name: string };
  env: "prod" | "preview";
  role: Role;
  bundle: { baseUrl: string; files: FileEntry[] };
  capabilities: Capabilities;
  appToken: string;
  appTokenExpiresAt: string;
};

export type DataEnv = "prod" | "preview";
export type Member = { accountId: string; email: string; displayName: string | null; role: Role; addedAt: string };
export type Invite = { id: string; role: "admin" | "member"; expiresAt: string; maxUses: number | null; uses?: number };
export type ConsoleLevel = "log" | "info" | "warn" | "error";
export type AppRequest = {
  id: string;
  appId: string;
  appName: string;
  text: string;
  status: "open" | "done" | "dismissed";
  author: { id: string; name: string; isYou: boolean };
  createdAt: string;
  updatedAt: string;
};
export type AppPerson = { id: string; name: string; role: Role; isYou: boolean; connection: "you" | "connected" | "requested" | "incoming" | "none" };
export type ConnectionRequest = { id: string; name: string; app: string | null; at: string };
export type InviteRef = { token: string } | { code: string };
const inviteBase = (by: InviteRef) => ("token" in by ? `/v1/invites/${by.token}` : `/v1/invites/code/${encodeURIComponent(by.code)}`);
export type InviteInfo = {
  app: Pick<App, "id" | "name" | "icon" | "color">;
  space?: string;
  invitedBy: string;
  role: Role;
  usable: boolean;
  reason: string | null;
  alreadyIn: Role | null;
  needsApproval: boolean;
  /** People the joiner may choose to connect with; null when it isn't theirs to choose. */
  connectChoices: { id: string; name: string }[] | null;
};
export type JoinRequest = { id: string; appId: string; app: string; space: string | null; name: string; at: string };
export type Connection = { id: string; name: string; since: string; via: string | null; apps: { id: string; name: string; icon: string | null; color: string | null }[] };
export type Idea = { id: string; text: string; createdAt: string };
export type RecordedError = { message: string; count: number; people: number; firstSeen: string; lastSeen: string; versions: number[]; surface: string | null; stack: string | null };
export type ViewerDoc = Record<string, unknown> & { id: string; ownerId: string; ownerEmail: string | null; createdAt: string; updatedAt: string };

export const isAdmin = (role: Role) => role === "owner" || role === "admin";

export const api = {
  methods: () => req<{ dev: boolean; google: boolean }>("GET", "/v1/auth/methods"),
  devLogin: (email: string) => req<unknown>("POST", "/v1/auth/dev-login", { email, surface: "web" }),
  logout: () => req<void>("POST", "/v1/auth/logout"),
  me: () => req<Account>("GET", "/v1/me"),
  apps: () => req<{ owned: App[]; shared: App[] }>("GET", "/v1/apps"),
  createApp: (name: string) => req<App>("POST", "/v1/apps", { name }),
  /** The template a new app starts from, with the CLAUDE.md guide. */
  template: () => req<{ files: Record<string, string> }>("GET", "/v1/template"),
  app: (id: string) => req<App>("GET", `/v1/apps/${id}`),
  /** Changes people asked for, across your apps (open by default). */
  requests: (status: AppRequest["status"] = "open") => req<{ requests: AppRequest[] }>("GET", `/v1/requests?status=${status}`),
  appRequests: (appId: string) => req<{ requests: AppRequest[] }>("GET", `/v1/apps/${appId}/requests`),
  createRequest: (appId: string, text: string) => req<AppRequest>("POST", `/v1/apps/${appId}/requests`, { text }),
  setRequestStatus: (appId: string, id: string, status: AppRequest["status"]) => req<AppRequest>("PATCH", `/v1/apps/${appId}/requests/${id}`, { status }),
  /** Your own list of app ideas (private to you). */
  ideas: () => req<{ ideas: Idea[] }>("GET", "/v1/ideas"),
  createIdea: (text: string) => req<Idea>("POST", "/v1/ideas", { text }),
  deleteIdea: (id: string) => req<void>("DELETE", `/v1/ideas/${id}`),
  /** Every library card's data, read as you (ADR-029). `date` is your local date. */
  cards: (date: string) => req<{ cards: { appId: string; deploymentId: string; data: unknown }[] }>("GET", `/v1/cards?date=${date}`),
  /** A card's page (immutable per deployment). */
  cardHtml: async (deploymentId: string) => {
    const res = await fetch(`/v1/cards/${deploymentId}/card.html`, { credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, "http_error", `HTTP ${res.status}`);
    return res.text();
  },
  updateApp: (id: string, patch: { name?: string; icon?: string | null; color?: string | null }) => req<App>("PATCH", `/v1/apps/${id}`, patch),
  deleteApp: (id: string) => req<void>("DELETE", `/v1/apps/${id}`),
  exportUrl: (id: string) => `/v1/apps/${id}/export`,
  launch: (appId: string, deploymentId?: string, spaceId?: string) => req<Launch>("POST", `/v1/apps/${appId}/launch`, { deploymentId, spaceId }),
  /** Live preview: a preview-data token following a local euclid.json (admins only). */
  devToken: (appId: string, manifest: unknown) =>
    req<{ appToken: string; appTokenExpiresAt: string }>("POST", `/v1/apps/${appId}/dev-token`, { manifest }),
  token: (appId: string, deploymentId?: string, spaceId?: string) =>
    req<{ appToken: string; appTokenExpiresAt: string }>("POST", `/v1/apps/${appId}/token`, { deploymentId, spaceId }),
  deployments: (appId: string) => req<Deployment[]>("GET", `/v1/apps/${appId}/deployments`),
  deployment: (id: string) => req<Deployment & { buildLog: string | null }>("GET", `/v1/deployments/${id}`),
  source: (id: string) => req<{ files: Record<string, string> }>("GET", `/v1/deployments/${id}/source`),
  createDeployment: (appId: string, body: { baseDeploymentId?: string; files: Record<string, string | null>; message?: string; force?: boolean }) =>
    req<Deployment>("POST", `/v1/apps/${appId}/deployments`, body),
  promote: (appId: string, deploymentId: string) => req<unknown>("POST", `/v1/apps/${appId}/promote`, { deploymentId }),
  uploadFile: (deploymentId: string, path: string, bytes: Uint8Array) =>
    req<unknown>("PUT", `/v1/deployments/${deploymentId}/bundle/files/${path}`, undefined, bytes as Uint8Array<ArrayBuffer>),
  complete: (deploymentId: string, files: FileEntry[]) => req<Deployment>("POST", `/v1/deployments/${deploymentId}/bundle/complete`, { files }),
  /** Live preview on the phone: replaces this person's preview build (files as base64). */
  devBuild: (appId: string, manifest: unknown, files: { path: string; base64: string }[]) =>
    req<{ build: number; updatedAt: string }>("PUT", `/v1/apps/${appId}/dev-build`, { manifest, files }),
  dataCollections: (appId: string, env: DataEnv) =>
    req<{ collections: { name: string; count: number; lastUpdated: string }[] }>("GET", `/v1/apps/${appId}/data?env=${env}`),
  dataDocs: (appId: string, env: DataEnv, collection: string, cursor?: string) =>
    req<{ items: ViewerDoc[]; nextCursor?: string }>("GET", `/v1/apps/${appId}/data/${collection}?env=${env}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
  saveTestDoc: (appId: string, collection: string, id: string, data: Record<string, unknown>) =>
    req<ViewerDoc>("PUT", `/v1/apps/${appId}/data/${collection}/${encodeURIComponent(id)}?env=preview`, data),
  deleteTestDoc: (appId: string, collection: string, id: string) => req<void>("DELETE", `/v1/apps/${appId}/data/${collection}/${encodeURIComponent(id)}?env=preview`),
  resetTestData: (appId: string) => req<{ deleted: number }>("DELETE", `/v1/apps/${appId}/data?env=preview`),
  devConsole: (appId: string, after: number) =>
    req<{ seq: number; lines: { seq: number; level: ConsoleLevel; text: string; at: string }[] }>("GET", `/v1/apps/${appId}/dev-build/console?after=${after}`),
  errors: (appId: string) => req<{ errors: RecordedError[] }>("GET", `/v1/apps/${appId}/errors`),
  members: (appId: string) => req<{ members: Member[] }>("GET", `/v1/apps/${appId}/members`),
  addMember: (appId: string, email: string, role: "admin" | "member") => req<{ members: Member[] }>("POST", `/v1/apps/${appId}/members`, { email, role }),
  /** Share an app with one of your connections (no email needed). */
  addConnection: (appId: string, accountId: string, role: "admin" | "member" = "member") => req<{ members: Member[] }>("POST", `/v1/apps/${appId}/members`, { accountId, role }),
  /** "spaces" apps: share one space with a connection. */
  addToSpace: (appId: string, accountId: string, spaceId: string) => req<unknown>("POST", `/v1/apps/${appId}/members`, { accountId, role: "member", spaceId }),
  /** The people you know on Lineform (ADR-033), with the apps you share. */
  connections: () => req<{ connections: Connection[] }>("GET", "/v1/connections"),
  removeConnection: (id: string) => req<void>("DELETE", `/v1/connections/${id}`),
  /** Everyone in an app with how you stand with each, and whether you can bring people in (any member may ask). */
  appPeople: (appId: string, spaceId?: string) =>
    req<{ people: AppPerson[]; canInvite: boolean; sharerChooses?: boolean; space?: { id: string; name: string } }>("GET", `/v1/apps/${appId}/people${spaceId ? `?space=${spaceId}` : ""}`),
  requestConnection: (to: string, appId: string) => req<{ status: "connected" | "requested" }>("POST", "/v1/connections/requests", { to, appId }),
  connectionRequests: () => req<{ incoming: ConnectionRequest[]; outgoing: ConnectionRequest[] }>("GET", "/v1/connections/requests"),
  acceptConnection: (from: string) => req<{ status: "connected" }>("POST", `/v1/connections/requests/${from}/accept`),
  dropConnectionRequest: (other: string) => req<void>("DELETE", `/v1/connections/requests/${other}`),
  /** Stop being connected in one app (the Lineform connection stays). */
  disconnectIn: (other: string, appId: string) => req<void>("DELETE", `/v1/connections/${other}/apps/${appId}`),
  setRole: (appId: string, accountId: string, role: "admin" | "member") => req<{ members: Member[] }>("PATCH", `/v1/apps/${appId}/members/${accountId}`, { role }),
  removeMember: (appId: string, accountId: string) => req<void>("DELETE", `/v1/apps/${appId}/members/${accountId}`),
  invites: (appId: string) => req<{ invites: Invite[] }>("GET", `/v1/apps/${appId}/invites`),
  createInvite: (appId: string, role: "admin" | "member", where: { spaceId?: string; ownSpace?: boolean; connect?: "everyone" | "sharer"; code?: boolean; needsApproval?: boolean } = {}) =>
    req<Invite & { url: string }>("POST", `/v1/apps/${appId}/invites`, { role, ...where }),
  revokeInvite: (appId: string, inviteId: string) => req<void>("DELETE", `/v1/apps/${appId}/invites/${inviteId}`),
  /** An invite by link token, or by typed code. */
  invite: (by: InviteRef) => req<InviteInfo>("GET", inviteBase(by)),
  acceptInvite: (by: InviteRef, connectWith?: string[]) =>
    req<{ appId: string; role?: Role; alreadyIn?: boolean; pending?: boolean }>("POST", `${inviteBase(by)}/accept`, connectWith ? { connectWith } : undefined),
  /** Requests to join apps or spaces you can let people into. */
  joinRequests: () => req<{ requests: JoinRequest[] }>("GET", "/v1/join-requests"),
  answerJoinRequest: (appId: string, id: string, approve: boolean) => req<unknown>("POST", `/v1/apps/${appId}/join-requests/${id}`, { approve }),
  tokens: () => req<{ tokens: { id: string; kind: "cli" | "mcp"; label: string | null; lastUsedAt: string | null; createdAt: string }[] }>("GET", "/v1/tokens"),
  revokeToken: (id: string) => req<void>("DELETE", `/v1/tokens/${id}`),
  secrets: (appId: string) => req<{ keys: { service: string; updatedAt: string }[] }>("GET", `/v1/apps/${appId}/secrets`),
  setSecret: (appId: string, service: string, value: string) => req<void>("PUT", `/v1/apps/${appId}/secrets/${service}`, { value }),
  removeSecret: (appId: string, service: string) => req<void>("DELETE", `/v1/apps/${appId}/secrets/${service}`),
  grants: (appId: string) => req<{ grants: { appId: string; name: string; icon: string | null; color: string | null }[] }>("GET", `/v1/apps/${appId}/grants`),
  addGrant: (appId: string, consumerId: string) => req<{ appId: string; name: string }>("POST", `/v1/apps/${appId}/grants`, { appId: consumerId }),
  removeGrant: (appId: string, consumerId: string) => req<void>("DELETE", `/v1/apps/${appId}/grants/${consumerId}`),
  fail: (deploymentId: string, buildLog: string) => req<void>("POST", `/v1/deployments/${deploymentId}/bundle/fail`, { buildLog }),
};
