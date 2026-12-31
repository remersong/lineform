// The shell's client for the Lineform API. Same origin, so the session cookie authenticates every call.
import type { AgeRating, Capabilities, FileEntry, Content, Manifest, Privacy } from "@lineform/contracts";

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
/** Guests (ADR-047). `draft`: the version it opens with test data; null for the live app. */
export type GuestLink = { id: string; name: string; url: string; code: string | null; group: string | null; draft: number | null; createdAt: string; expiresAt: string | null; people: number; lastUsedAt: string | null };
/** `known`: the app checked who this is, so removing them holds. */
export type GuestPerson = { id: string; name: string | null; link: string; lastSeenAt: string; known: boolean; removed: boolean };
type GuestApp = Pick<App, "id" | "name" | "icon" | "color" | "iconDesign">;
export type GuestLaunch = {
  app: GuestApp; step: "in" | "door"; key?: string; deployment: { id: string; number: number }; env: "prod" | "preview"; bundle: { baseUrl: string }; connects: string[];
  user: { id: string; displayName: string | null }; info: Record<string, unknown>; space?: { id: string; name: string }; appToken?: string; appTokenExpiresAt?: string;
};
export type GuestOpen = GuestLaunch | { app: GuestApp; step: "code" };
export type Account = {
  id: string;
  email: string;
  displayName: string | null;
  about: string | null;
  /** The address of your picture. */
  picture: string | null;
  /** Whether apps show on your profile unless you say otherwise for one. Null: you haven't chosen, so none do. */
  showApps: boolean | null;
  friendRequests: boolean;
  /** The highest age rating they may open (ADR-052); null: not asked yet. */
  ageGroup: AgeRating | null;
};
/** An app's age rating (null: its maker hasn't said what's in it), what gives it that, and what keeps you out of it. */
export type Rated = { ageRating: AgeRating | null; contains: string[]; raised: boolean; blocked: "age_needed" | "too_young" | null };
export type Person = { id: string; name: string; picture: string | null };
export type FriendStatus = "you" | "friends" | "requested" | "incoming" | "none";
type ProfileIcon = { id: string; name: string; icon: string | null; color: string | null; iconDesign?: unknown };
export type Friends = {
  friends: (Person & { at: string; isNew: boolean; apps: ProfileIcon[] })[];
  incoming: Person[];
  outgoing: Person[];
  /** Friends asking you for an app on your profile. */
  asks: (Person & { askId: string; app: { id: string; name: string } })[];
  suggestions: (Person & { via: string | null })[];
};
/** Someone inviting you to an app (or, if you have it, to connect in it). `connectUs`: accepting can also connect you. */
export type AppInvitation = { id: string; app: ProfileIcon; space: string | null; role: "admin" | "member"; from: Person; at: string; alreadyIn: boolean; connectUs: boolean; ageRating: AgeRating | null; privacy: Privacy };
export type SentInvitation = { id: string; app: ProfileIcon; space: string | null; to: Person; at: string };
/** `about` and `apps` are null unless you're friends. */
export type Profile = Person & {
  friend: FriendStatus;
  canAsk: boolean;
  about: string | null;
  apps: (ProfileIcon & { ownerName: string | null; get: "have" | "ask" | "asked" | "closed" })[] | null;
};
export type ProfileChoice = ProfileIcon & { ownerName: string | null; allowed: boolean; shown: boolean };
export type App = Rated & {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  color: string | null;
  role: Role;
  liveDeploymentId: string | null;
  /** Lineform took it down. Only its owner still sees it. */
  takenDown?: true;
  /** Whether it may appear on people's profiles. */
  onProfiles: boolean;
  liveDeploymentNumber: number | null;
  /** What the live version connects to (shown to everyone who uses it). */
  capabilities: Capabilities;
  /** Who can see what people add to it, in words; null before a version is live. */
  privacy: Privacy | null;
  /** What says what's in it, for the people who run it: its live code, and its page. Null: that one doesn't say. */
  content?: { code: Content[] | null; here: Content[] | null };
  /** Your own copy of someone's app, with their newer version if there is one. */
  copy?: { update: { deploymentId: string; message: string | null; changes: string[] } | null };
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
/** What someone lets one app have (ADR-046). Null: they haven't been asked. */
export type Permissions = { profile: boolean | null; location: boolean | null; reminders: boolean | null };
export type Launch = {
  deployment: { id: string; number: number };
  /** Apps with "sharing": "groups" (ADR-034): the group this session is in. */
  space?: { id: string; name: string };
  env: "prod" | "preview";
  role: Role;
  bundle: { baseUrl: string; files: FileEntry[] };
  capabilities: Capabilities;
  permissions: Permissions;
  /** Who the app may be told is using it. */
  user: { id: string; displayName: string | null; picture: string | null };
  appToken: string;
  appTokenExpiresAt: string;
};

export type ServerCall = {
  id: number;
  kind: "request" | "hook" | "schedule";
  name: string;
  /** 0: it never answered. */
  status: number;
  ms: number;
  error: string | null;
  lines: { level: "log" | "info" | "warn" | "error"; text: string; at: number }[];
  /** null: a live preview. */
  version: number | null;
  at: string;
};
export type DataEnv = "prod" | "preview";
/** `name`: "Someone" if they don't share it with the app and you don't know each other. */
export type Member = { accountId: string; name: string; role: Role; addedAt: string };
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
export type AppPerson = { id: string; name: string; role: Role; isYou: boolean; connection: "you" | "connected" | "requested" | "incoming" | "none"; mutual?: number; friend?: boolean; picture?: string | null; /** They don't share their name with this app: don't pass it on. */ nameHidden?: true };
/** An app's server introduced you to someone, and you haven't seen it yet. */
export type Introduction = { appId: string; app: string; id: string; name: string; at: string };
export type ReportAction = "remove_item" | "remove_person" | "dismiss" | "rate_16" | "rate_18" | "take_down_app" | "close_account";
export type TakenDown = { apps: { id: string; name: string; owner: string; at: string }[]; accounts: { id: string; name: string; at: string; why: "age" | null }[]; rated: { id: string; name: string; owner: string; age: 16 | 18 }[] };
export type ReportReason = "harassment" | "inappropriate" | "spam" | "age" | "other";
export type Report = {
  id: string;
  /** Null when it's about someone's profile. */
  app: { id: string; name: string } | null;
  person: { id: string; name: string };
  reason: ReportReason;
  details: string | null;
  /** The item as it was when it was reported. */
  item: { collection: string; id: string; data: Record<string, unknown> } | null;
  aboutMakers: boolean;
  /** About the app itself; `person` is its owner. */
  aboutApp: boolean;
  status: "open" | "item_removed" | "person_removed" | "dismissed" | "app_taken_down" | "account_closed" | "rated";
  at: string;
  /** Only for Lineform's moderators. */
  reportedBy?: string | null;
};
export type ConnectionRequest = { id: string; name: string; appId?: string | null; app: string | null; at: string };
export type InviteRef = { token: string } | { code: string };
const inviteBase = (by: InviteRef) => ("token" in by ? `/v1/invites/${by.token}` : `/v1/invites/code/${encodeURIComponent(by.code)}`);
export type InviteInfo = Rated & {
  app: Pick<App, "id" | "name" | "icon" | "color">;
  privacy: Privacy;
  space?: string;
  invitedBy: string;
  role: Role;
  usable: boolean;
  reason: string | null;
  alreadyIn: Role | null;
  needsApproval: boolean;
  /** "connections" apps: using it connects you with invitedBy, unless you turn that off. */
  connectUs?: boolean;
  /** People the joiner may choose to connect with; null when it isn't theirs to choose. */
  connectChoices: { id: string; name: string }[] | null;
};
export type JoinRequest = { id: string; appId: string; app: string; space: string | null; name: string; at: string };
export type Connection = { id: string; name: string; since: string; via: string | null; apps: { id: string; name: string; icon: string | null; color: string | null }[] };
export type Idea = { id: string; text: string; createdAt: string };
export type RecordedError = { message: string; count: number; people: number; firstSeen: string; lastSeen: string; versions: number[]; surface: string | null; stack: string | null };
export type ViewerDoc = Record<string, unknown> & { id: string; ownerId: string; ownerName: string | null; createdAt: string; updatedAt: string };

export type CopyInfo = Omit<Rated, "raised"> & { raised: boolean; app: ProfileIcon; from: string; privacy: string[]; needsKeys: string[] };
/** Something the people who run an app did. */
export type Did = { id: number; kind: "live" | "admin" | "not_admin" | "removed" | "download" | "secret"; detail: string | null; at: string; by: string };

export const isAdmin = (role: Role) => role === "owner" || role === "admin";

export const api = {
  methods: () => req<{ dev: boolean; google: boolean }>("GET", "/v1/auth/methods"),
  devLogin: (email: string) => req<unknown>("POST", "/v1/auth/dev-login", { email, surface: "web" }),
  logout: () => req<void>("POST", "/v1/auth/logout"),
  me: () => req<Account>("GET", "/v1/me"),
  updateMe: (patch: Partial<Pick<Account, "displayName" | "about" | "friendRequests"> & { showApps: boolean }>) => req<Account>("PATCH", "/v1/me", patch),
  /** `born`: a year and month, like 1990-05. Not open: they're under 13, and the account is closed. */
  sayAge: (born: string) => req<{ open: boolean }>("POST", "/v1/me/age", { born }),
  deleteAccount: (email: string) => req<void>("DELETE", "/v1/me", { email }),
  setPicture: (picture: Blob) => req<Account>("PUT", "/v1/me/picture", undefined, picture),
  removePicture: () => req<Account>("DELETE", "/v1/me/picture"),
  profileApps: () => req<{ apps: ProfileChoice[] }>("GET", "/v1/me/apps"),
  showOnProfile: (appId: string, shown: boolean) => req<{ shown: boolean }>("PATCH", `/v1/me/apps/${appId}`, { shown }),
  profile: (id: string) => req<Profile>("GET", `/v1/profiles/${id}`),
  reportProfile: (id: string, body: { reason: ReportReason; details?: string }) => req<{ reported: true }>("POST", `/v1/profiles/${id}/reports`, body),
  friends: () => req<Friends>("GET", "/v1/friends"),
  seenFriends: () => req<void>("POST", "/v1/friends/seen"),
  requestFriend: (to: string) => req<{ status: FriendStatus }>("POST", "/v1/friends/requests", { to }),
  acceptFriend: (from: string) => req<{ status: FriendStatus }>("POST", `/v1/friends/requests/${from}/accept`),
  dropFriendRequest: (other: string) => req<void>("DELETE", `/v1/friends/requests/${other}`),
  removeFriend: (id: string) => req<void>("DELETE", `/v1/friends/${id}`),
  dropSuggestion: (id: string) => req<void>("DELETE", `/v1/friends/suggestions/${id}`),
  makeFriendLink: () => req<{ url: string; expiresAt: string }>("POST", "/v1/friends/link"),
  dropFriendLinks: () => req<void>("DELETE", "/v1/friends/links"),
  friendLink: (token: string) => req<Person & { friend: FriendStatus }>("GET", `/v1/friends/link/${encodeURIComponent(token)}`),
  useFriendLink: (token: string) => req<{ id: string }>("POST", `/v1/friends/link/${encodeURIComponent(token)}`),
  askForApp: (personId: string, appId: string) => req<{ status: string }>("POST", "/v1/friends/asks", { personId, appId }),
  answerAsk: (id: string, share: boolean) => req<{ shared: boolean }>("POST", `/v1/friends/asks/${id}`, { share }),
  /** In "groups" apps this shares the app's current group, like adding someone from its page. */
  shareWithFriend: (appId: string, accountId: string) => req<unknown>("POST", `/v1/apps/${appId}/members`, { accountId, role: "member" }),
  invitations: () => req<{ incoming: AppInvitation[]; outgoing: SentInvitation[] }>("GET", "/v1/invitations"),
  answerInvitation: (id: string, accept: boolean, connectUs = true) => req<{ joined: boolean }>("POST", `/v1/invitations/${id}`, { accept, connectUs }),
  cancelInvitation: (id: string) => req<void>("DELETE", `/v1/invitations/${id}`),
  /** An app's unanswered invitations, for its owner and admins. */
  appInvitations: (appId: string) => req<{ invitations: { id: string; name: string; role: "admin" | "member"; space: string | null; at: string }[] }>("GET", `/v1/apps/${appId}/invitations`),
  /** Leaves an app: it goes from your apps, and someone in it can invite you again. */
  leaveApp: (appId: string) => req<void>("DELETE", `/v1/apps/${appId}/members/me`),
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
  updateApp: (id: string, patch: { name?: string; icon?: string | null; color?: string | null; onProfiles?: boolean; contains?: Content[] }) => req<App>("PATCH", `/v1/apps/${id}`, patch),
  deleteApp: (id: string) => req<void>("DELETE", `/v1/apps/${id}`),
  exportApp: (id: string) =>
    req<{ liveVersion: { source: Record<string, string> } | null; newestVersion?: { number: number; source: Record<string, string> }; data: unknown }>("GET", `/v1/apps/${id}/export`),
  /** What you added to an app, whoever runs it. */
  myDataUrl: (id: string) => `/v1/apps/${id}/my-data`,
  activity: (id: string) => req<{ activity: Did[] }>("GET", `/v1/apps/${id}/activity`),
  /** Yes to a live version that shows more than the last one you said yes to. */
  agree: (id: string, deploymentId: string) => req<void>("POST", `/v1/apps/${id}/agree`, { deploymentId }),
  copyLinks: (id: string) => req<{ links: { id: string; createdAt: string; expiresAt: string }[] }>("GET", `/v1/apps/${id}/copy-links`),
  createCopyLink: (id: string) => req<{ id: string; url: string; expiresAt: string }>("POST", `/v1/apps/${id}/copy-links`, {}),
  removeCopyLink: (id: string, linkId: string) => req<void>("DELETE", `/v1/apps/${id}/copy-links/${linkId}`),
  copyInfo: (token: string) => req<CopyInfo>("GET", `/v1/copies/${encodeURIComponent(token)}`),
  takeCopy: (token: string) => req<App>("POST", `/v1/copies/${encodeURIComponent(token)}`),
  takeCopyUpdate: (id: string, deploymentId: string) => req<App>("POST", `/v1/apps/${id}/copy-update`, { deploymentId }),
  exportUrl: (id: string) => `/v1/apps/${id}/export`,
  launch: (appId: string, deploymentId?: string, spaceId?: string) => req<Launch>("POST", `/v1/apps/${appId}/launch`, { deploymentId, spaceId }),
  /** Live preview: a preview-data token following a local lineform.json (admins only). */
  /** `server`: the preview's server code, null for none, left out to keep what it had. */
  devToken: (appId: string, manifest: unknown, server?: string | null) =>
    req<{ appToken: string; appTokenExpiresAt: string }>("POST", `/v1/apps/${appId}/dev-token`, { manifest, server }),
  token: (appId: string, deploymentId?: string, spaceId?: string) =>
    req<{ appToken: string; appTokenExpiresAt: string }>("POST", `/v1/apps/${appId}/token`, { deploymentId, spaceId }),
  deployments: (appId: string) => req<Deployment[]>("GET", `/v1/apps/${appId}/deployments`),
  deployment: (id: string) => req<Deployment & { buildLog: string | null; files: FileEntry[] | null }>("GET", `/v1/deployments/${id}`),
  source: (id: string) => req<{ files: Record<string, string> }>("GET", `/v1/deployments/${id}/source`),
  createDeployment: (appId: string, body: { baseDeploymentId?: string; files: Record<string, string | null>; message?: string; force?: boolean }) =>
    req<Deployment>("POST", `/v1/apps/${appId}/deployments`, body),
  promote: (appId: string, deploymentId: string) => req<unknown>("POST", `/v1/apps/${appId}/promote`, { deploymentId }),
  uploadFile: (deploymentId: string, path: string, bytes: Uint8Array) =>
    req<unknown>("PUT", `/v1/deployments/${deploymentId}/bundle/files/${path}`, undefined, bytes as Uint8Array<ArrayBuffer>),
  /** `warnings`: what the build noticed, for the AI that wrote it. */
  complete: (deploymentId: string, files: FileEntry[], warnings: string[] = [], lock: string | null = null) => req<Deployment>("POST", `/v1/deployments/${deploymentId}/bundle/complete`, { files, warnings: warnings.slice(0, 40).map((w) => w.slice(0, 1000)), ...(lock && { lock }) }),
  /** Live preview on the phone: replaces this person's preview build (files as base64). */
  devBuild: (appId: string, manifest: unknown, files: { path: string; base64: string }[]) =>
    req<{ build: number; updatedAt: string }>("PUT", `/v1/apps/${appId}/dev-build`, { manifest, files }),
  /** The newest build sent with Show on iPhone, for its page in Safari. */
  latestDevBuild: (appId: string) =>
    req<{ build: number; files: { path: string; base64: string }[]; capabilities: Launch["capabilities"]; role: App["role"]; appToken: string; appTokenExpiresAt: string }>("GET", `/v1/apps/${appId}/dev-build`),
  devBuildStatus: (appId: string) => req<{ build: number }>("GET", `/v1/apps/${appId}/dev-build/status`),
  devBuildToken: (appId: string) => req<{ appToken: string; appTokenExpiresAt: string }>("GET", `/v1/apps/${appId}/dev-build/status?token=1`),
  sendConsole: (appId: string, lines: { level: ConsoleLevel; text: string; at: string }[]) => req<unknown>("POST", `/v1/apps/${appId}/dev-build/console`, { lines }),
  dataCollections: (appId: string, env: DataEnv) =>
    req<{ collections: { name: string; count: number; hidden: number; lastUpdated: string }[] }>("GET", `/v1/apps/${appId}/data?env=${env}`),
  dataDocs: (appId: string, env: DataEnv, collection: string, cursor?: string) =>
    req<{ items: ViewerDoc[]; nextCursor?: string }>("GET", `/v1/apps/${appId}/data/${collection}?env=${env}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
  saveTestDoc: (appId: string, collection: string, id: string, data: Record<string, unknown>) =>
    req<ViewerDoc>("PUT", `/v1/apps/${appId}/data/${collection}/${encodeURIComponent(id)}?env=preview`, data),
  deleteTestDoc: (appId: string, collection: string, id: string) => req<void>("DELETE", `/v1/apps/${appId}/data/${collection}/${encodeURIComponent(id)}?env=preview`),
  resetTestData: (appId: string) => req<{ deleted: number }>("DELETE", `/v1/apps/${appId}/data?env=preview`),
  devConsole: (appId: string, after: number) =>
    req<{ seq: number; lines: { seq: number; level: ConsoleLevel; text: string; at: string }[] }>("GET", `/v1/apps/${appId}/dev-build/console?after=${after}`),
  /** The app's own server (ADR-044): where webhooks go, the live version's jobs, and what it printed. */
  server: (appId: string) => req<{ live: boolean; hooks: string; schedules: { name: string; cron: string; timezone: string; nextAt: string }[] }>("GET", `/v1/apps/${appId}/server`),
  serverCalls: (appId: string, env: DataEnv, after = 0) => req<{ calls: ServerCall[] }>("GET", `/v1/apps/${appId}/server/calls?env=${env}&after=${after}`),
  runSchedule: (appId: string, name: string, deploymentId?: string) => req<{ ok: boolean; error: string | null }>("POST", `/v1/apps/${appId}/server/schedules/${name}/run`, { deploymentId }),
  errors: (appId: string) => req<{ errors: RecordedError[] }>("GET", `/v1/apps/${appId}/errors`),
  members: (appId: string) => req<{ members: Member[] }>("GET", `/v1/apps/${appId}/members`),
  /** These three invite: the person is in once they accept. */
  addMember: (appId: string, email: string, role: "admin" | "member", connectUs = true) => req<unknown>("POST", `/v1/apps/${appId}/members`, { email, role, connectUs }),
  /** Share an app with one of your connections (no email needed). */
  addConnection: (appId: string, accountId: string, role: "admin" | "member" = "member", connectUs = true) =>
    req<unknown>("POST", `/v1/apps/${appId}/members`, { accountId, role, connectUs }),
  /** "groups" apps: share one group with a connection. */
  addToSpace: (appId: string, accountId: string, spaceId: string) => req<unknown>("POST", `/v1/apps/${appId}/members`, { accountId, role: "member", spaceId }),
  /** The people you know on Lineform (ADR-033), with the apps you share. */
  connections: () => req<{ connections: Connection[] }>("GET", "/v1/connections"),
  removeConnection: (id: string) => req<void>("DELETE", `/v1/connections/${id}`),
  /** Everyone in an app with how you stand with each, and whether you can bring people in (any member may ask). */
  appPeople: (appId: string, spaceId?: string) =>
    req<{ people: AppPerson[]; canInvite: boolean; connections?: boolean; connectUs?: boolean; sharerChooses?: boolean; space?: { id: string; name: string } }>("GET", `/v1/apps/${appId}/people${spaceId ? `?space=${spaceId}` : ""}`),
  requestConnection: (to: string, appId: string) => req<{ status: "connected" | "requested" }>("POST", "/v1/connections/requests", { to, appId }),
  connectionRequests: () => req<{ incoming: ConnectionRequest[]; outgoing: ConnectionRequest[] }>("GET", "/v1/connections/requests"),
  acceptConnection: (from: string, appId?: string | null) => req<{ status: "connected" }>("POST", `/v1/connections/requests/${from}/accept${appId ? `?app=${appId}` : ""}`),
  dropConnectionRequest: (other: string, appId?: string | null) => req<void>("DELETE", `/v1/connections/requests/${other}${appId ? `?app=${appId}` : ""}`),
  introductions: () => req<{ introductions: Introduction[] }>("GET", "/v1/connections/introductions"),
  seenIntroduction: (i: Introduction) => req<void>("DELETE", `/v1/connections/introductions/${i.appId}/${i.id}`),
  blocked: () => req<{ blocked: { id: string; name: string; at: string }[] }>("GET", "/v1/blocks"),
  block: (personId: string) => req<{ blocked: true }>("POST", "/v1/blocks", { personId }),
  unblock: (personId: string) => req<void>("DELETE", `/v1/blocks/${personId}`),
  report: (appId: string, body: { personId: string; reason: ReportReason; details?: string; item?: { collection: string; id: string }; spaceId?: string }) =>
    req<{ reported: true }>("POST", `/v1/apps/${appId}/reports`, body),
  /** About the app itself: only Lineform's moderators see it. */
  reportApp: (appId: string, body: { reason: ReportReason; details?: string }) => req<{ reported: true }>("POST", `/v1/apps/${appId}/reports`, { app: true, ...body }),
  setPermissions: (appId: string, body: Partial<Record<keyof Permissions, boolean>>) => req<Permissions>("PATCH", `/v1/apps/${appId}/permissions`, body),
  /** Moderators only. */
  takenDown: () => req<TakenDown>("GET", "/v1/moderation"),
  askAgeAgain: (email: string) => req<{ asked: true }>("POST", "/v1/moderation/age", { email }),
  restore: (what: { appId: string } | { ratedAppId: string } | { accountId: string }) => req<{ restored: true }>("POST", "/v1/moderation/restore", what),
  /** Reports waiting on you: from apps you run, or for a moderator, all of Lineform's. */
  reports: () => req<{ moderator: boolean; reports: Report[] }>("GET", "/v1/reports"),
  answerReport: (id: string, action: ReportAction) => req<{ status: string }>("POST", `/v1/reports/${id}`, { action }),
  /** Stop sharing with someone in one app (being friends stays). */
  disconnectIn: (other: string, appId: string) => req<void>("DELETE", `/v1/connections/${other}/apps/${appId}`),
  setRole: (appId: string, accountId: string, role: "admin" | "member") => req<{ members: Member[] }>("PATCH", `/v1/apps/${appId}/members/${accountId}`, { role }),
  removeMember: (appId: string, accountId: string) => req<void>("DELETE", `/v1/apps/${appId}/members/${accountId}`),
  invites: (appId: string) => req<{ invites: Invite[] }>("GET", `/v1/apps/${appId}/invites`),
  createInvite: (appId: string, role: "admin" | "member", where: { spaceId?: string; ownSpace?: boolean; connectUs?: boolean; connect?: "everyone" | "sharer"; code?: boolean; needsApproval?: boolean } = {}) =>
    req<Invite & { url: string }>("POST", `/v1/apps/${appId}/invites`, { role, ...where }),
  groups: (appId: string) => req<{ spaces: { id: string; name: string }[] }>("GET", `/v1/apps/${appId}/spaces`),
  guestLinks: (appId: string) => req<{ ready: boolean; ownDoor: boolean; links: GuestLink[] }>("GET", `/v1/apps/${appId}/guest-links`),
  createGuestLink: (appId: string, body: { name: string; code?: string; spaceId?: string; deploymentId?: string }) => req<GuestLink>("POST", `/v1/apps/${appId}/guest-links`, body),
  changeGuestLink: (appId: string, id: string, body: { name?: string; code?: string | null }) => req<GuestLink>("PATCH", `/v1/apps/${appId}/guest-links/${id}`, body),
  removeGuestLink: (appId: string, id: string) => req<void>("DELETE", `/v1/apps/${appId}/guest-links/${id}`),
  guests: (appId: string) => req<{ guests: GuestPerson[] }>("GET", `/v1/apps/${appId}/guests`),
  removeGuest: (appId: string, id: string) => req<void>("DELETE", `/v1/apps/${appId}/guests/${id}`),
  restoreGuest: (appId: string, id: string) => req<void>("POST", `/v1/apps/${appId}/guests/${id}/restore`),
  guestOpen: (token: string, key?: string) => req<GuestOpen>("POST", "/v1/guest/open", { token, ...(key && { key }) }),
  guestEnter: (token: string, body: { code?: string; answers?: Record<string, string> }) => req<GuestOpen>("POST", "/v1/guest/enter", { token, ...body }),
  guestToken: (token: string, key: string) => req<{ appToken: string; appTokenExpiresAt: string }>("POST", "/v1/guest/token", { token, key }),
  guestName: (token: string, key: string, name: string) => req<{ name: string }>("POST", "/v1/guest/name", { token, key, name }),
  guestLeave: (token: string, key: string) => req<void>("POST", "/v1/guest/leave", { token, key }),
  guestReport: (token: string, body: { reason: ReportReason; details?: string }) => req<{ ok: boolean }>("POST", "/v1/guest/report", { token, ...body }),
  revokeInvite: (appId: string, inviteId: string) => req<void>("DELETE", `/v1/apps/${appId}/invites/${inviteId}`),
  /** An invite by link token, or by typed code. */
  invite: (by: InviteRef) => req<InviteInfo>("GET", inviteBase(by)),
  acceptInvite: (by: InviteRef, choice: { connectUs?: boolean; connectWith?: string[] } = {}) =>
    req<{ appId: string; role?: Role; alreadyIn?: boolean; pending?: boolean }>("POST", `${inviteBase(by)}/accept`, choice),
  /** Requests to join apps or groups you can let people into. */
  joinRequests: () => req<{ requests: JoinRequest[] }>("GET", "/v1/join-requests"),
  answerJoinRequest: (appId: string, id: string, approve: boolean) => req<unknown>("POST", `/v1/apps/${appId}/join-requests/${id}`, { approve }),
  signInLink: (code: string) => req<{ label: string }>("GET", `/v1/auth/link/${code}`),
  answerSignInLink: (code: string, allow: boolean) => req<{ ok: boolean }>("POST", `/v1/auth/link/${code}/answer`, { allow }),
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
