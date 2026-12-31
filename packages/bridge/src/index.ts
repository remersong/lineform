// Bridge protocol v1 between a mini app (the SDK) and its shell (web shell or iOS hub). See docs/sdk.md.
// Types only: the SDK imports this, and every app bundles the SDK. Runtime validation lives in ./schemas.

export const BRIDGE_VERSION = 1;

export type Msg<T extends string = string, P = unknown> = { v: 1; id: string; type: T; payload?: P; replyTo?: string };

/** "guest": came by a link, without an account (ADR-047). */
export type Role = "owner" | "admin" | "member" | "guest";
/** `in`: false while the app shows its own way in; there's no token yet, so nothing can be read or saved. `info`: what the app's server said about them. */
export type GuestState = { in: boolean; info: Record<string, unknown> };
export type Surface = "ios" | "web";
export type Theme = "light" | "dark";

export type InitPayload = {
  token: string;
  tokenExpiresAt: string;
  apiUrl: string;
  /**
   * `displayName` and `picture` are null unless the person shares them with this app (ADR-046). `picture` is an address, missing from
   * shells made before profiles (ADR-036). `email` is always "": apps saved before ADR-046 may still read it.
   */
  user: { id: string; displayName: string | null; /** @deprecated Always empty: apps aren't given email addresses. */ email: string; picture?: string | null };
  app: { id: string; name: string; role: Role; env: "prod" | "preview"; deploymentNumber: number };
  surface: Surface;
  theme: Theme;
  safeArea: { top: number; right: number; bottom: number; left: number };
  locale: string;
  /** The group this session is in, for apps with `"sharing": "groups"` (ADR-034; "spaces" was their first name). Absent otherwise. */
  space?: { id: string; name: string };
  /** Only for guests. Shells for people with accounts never send it. */
  guest?: GuestState;
};

export type ReminderRule = {
  id: string;
  title: string;
  body?: string;
  firstAt: string; // "HH:MM", local time
  repeatEveryMinutes?: number;
  maxPerDay?: number;
  doneWhen?: { collection: string; id: string };
  action?: { label: string; set: { collection: string; id: string; data: Record<string, unknown> } };
};

/** App → shell requests and the payload each one carries. */
export type AppToShell = {
  hello: { sdkVersion: string };
  "token.refresh": undefined;
  "shell.home": undefined;
  "shell.setTitle": { title: string };
  /** Sent for every uncaught error so the shell can show it; `recorded` = the SDK already saved it via the API. */
  "error.report": { message: string; stack?: string; recorded?: boolean };
  "reminders.set": ReminderRule;
  "reminders.markDone": { id: string; date?: string };
  "reminders.remove": { id: string };
  "reminders.list": undefined;
  /** The device's location; the app must declare `"device": ["location"]` in lineform.json. */
  "device.location": undefined;
  // Native feel (ADR-026), modeled on Telegram's mini-app API. Haptics are fire-and-forget (no reply).
  "haptics.impact": { style: HapticImpact };
  "haptics.notification": { type: HapticNotification };
  "haptics.selection": undefined;
  /** A native alert (`kind: "alert"`) or action sheet (`"sheet"`). Reply: `{ buttonId }`, null if dismissed. */
  "ui.dialog": DialogOptions;
  /** The system share sheet. Reply: `{ completed }`. */
  "ui.share": { text?: string; url?: string };
  /** Opens an http(s) link outside the app: its own app if installed, else a browser. Reply: `{ opened }`. */
  "ui.open": { url: string };
  /** A console line from a preview (live data apps don't send these). No reply. */
  console: { level: "log" | "info" | "warn" | "error"; text: string };
  // People (ADR-033). The shell owns these screens, so the app learns only what the person chose.
  /** Pick people from this app. With `include: "connections"`, friends outside it can be invited there, but aren't in the
   * reply until they accept. Reply: `{ people }`, empty if cancelled. */
  "people.pick": { title?: string; multiple?: boolean; include?: "members" | "connections" };
  /** The shell's "add people" screen for this app: friends to invite, or a link to share. Reply: `{ added }`, how many were invited. */
  "people.invite": SheetText | undefined;
  /** Ask to connect with someone in this app, after the shell confirms. Reply: `{ status }`. */
  "people.connect": { id: string } & SheetText;
  /** The shell's drop-in people screen: everyone in the app, requests, Connect, Add people. Reply: `{ changed }`. */
  "people.open": SheetText | undefined;
  /**
   * For apps' own people screens: the shell does it right away (no sheet) and shows a short notice, so it never
   * happens unseen. request → `{ status: "connected" | "requested" }`; accept → `{ status: "connected" }`; decline and
   * disconnect (in this app only) → `{ ok }`.
   */
  "people.request": { id: string };
  "people.accept": { id: string };
  "people.decline": { id: string };
  "people.disconnect": { id: string };
  /**
   * The shell's report-or-block screen for someone, and optionally an item of theirs. Reply: `{ reported, blocked }`.
   */
  "people.report": { id: string; item?: { collection: string; id: string } };
  /** People joined, left or connected (heard over live data). No reply; the shell checks whether it has something to tell the person. */
  "people.changed": undefined;
  /** Reopen the app in another of the person's spaces (shell checks they're in it). Reply `{ ok }`, then the app reloads. */
  "spaces.open": { id: string };
  // Guests (ADR-047), on the web only: the SDK sends these just when init had `guest`.
  /** What someone typed to get in. Reply `{ ok }` and the app starts again as them, or an error to show. */
  "guest.enter": { answers: Record<string, string> };
  /** What to call them. Reply: `{ name }`. */
  "guest.setName": { name: string };
  /** Done here: the next person on this device starts fresh. The app starts again. */
  "guest.leave": undefined;
  /** The API said their visit is over. No reply; the shell opens the link again. */
  "guest.ended": undefined;
  /** The native photo picker or camera (iPhone). Reply: `{ photos }`, empty if cancelled. */
  "photos.pick": { source: "library" | "camera"; multiple?: boolean; maxDimension?: number };
};

export type HapticImpact = "light" | "medium" | "heavy" | "soft" | "rigid";
export type HapticNotification = "success" | "warning" | "error";
export type DialogButton = { id: string; label: string; style?: "default" | "cancel" | "destructive" };
export type DialogOptions = { kind?: "alert" | "sheet"; title?: string; message?: string; buttons: DialogButton[] };
export type DialogReply = { buttonId: string | null };
export type ShareReply = { completed: boolean };
export type OpenReply = { opened: boolean };
export type PickedPerson = { id: string; name: string };
/** Apps' own wording on the shell's people screens (the app's color is used too). */
export type SheetText = { title?: string; message?: string };
export type PeopleReply = { people: PickedPerson[] };
export type ReportReply = { reported: boolean; blocked: boolean };
export type InviteReply = { added: number };
export type ConnectReply = { status: "connected" | "requested" | "cancelled" };
export type PickedPhoto = { name: string; type: string; width: number; height: number; base64: string };
export type PhotosReply = { photos: PickedPhoto[] };

/** Shell → app messages (replies carry `replyTo`). */
export type ShellToApp = {
  init: InitPayload;
  "theme.changed": { theme: Theme };
};

export type TokenRefreshReply = { token: string; tokenExpiresAt: string };
export type RemindersListReply = { supported: boolean; permission: "granted" | "denied" | "undetermined"; reminders: ReminderRule[] };
export type LocationReply = { latitude: number; longitude: number; accuracy: number };
export type ErrorReply = { error: { code: string; message: string } };
