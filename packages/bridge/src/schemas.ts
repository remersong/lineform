// Runtime validation for messages a shell receives from apps. Apps are untrusted, so shells parse everything.
// Not imported by the SDK (keeps zod out of app bundles).
import { z } from "zod";

const Envelope = z.object({ v: z.literal(1), id: z.string().min(1).max(64), type: z.string().max(64), replyTo: z.string().max(64).optional() });

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)");
const Ref = z.object({ collection: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), id: z.string().min(1).max(64) });

export const ReminderRule = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    title: z.string().min(1).max(80),
    body: z.string().max(200).optional(),
    firstAt: Hhmm,
    repeatEveryMinutes: z.number().int().min(5).max(720).optional(),
    maxPerDay: z.number().int().min(1).max(24).optional(),
    doneWhen: Ref.optional(),
    action: z
      .object({ label: z.string().min(1).max(30), set: Ref.extend({ data: z.record(z.string(), z.unknown()) }) })
      .optional(),
  })
  .strict();

/** Every app → shell message, discriminated by type. */
const SheetText = z.object({ title: z.string().max(80).optional(), message: z.string().max(300).optional() });

export const AppMessage = z.discriminatedUnion("type", [
  Envelope.extend({ type: z.literal("hello"), payload: z.object({ sdkVersion: z.string().max(20) }) }),
  Envelope.extend({ type: z.literal("token.refresh") }),
  Envelope.extend({ type: z.literal("shell.home") }),
  Envelope.extend({ type: z.literal("shell.setTitle"), payload: z.object({ title: z.string().max(80) }) }),
  Envelope.extend({ type: z.literal("error.report"), payload: z.object({ message: z.string().max(2000), stack: z.string().max(10_000).optional(), recorded: z.boolean().optional() }) }),
  Envelope.extend({ type: z.literal("reminders.set"), payload: ReminderRule }),
  Envelope.extend({ type: z.literal("reminders.markDone"), payload: z.object({ id: z.string().max(40), date: z.string().max(10).optional() }) }),
  Envelope.extend({ type: z.literal("reminders.remove"), payload: z.object({ id: z.string().max(40) }) }),
  Envelope.extend({ type: z.literal("reminders.list") }),
  Envelope.extend({ type: z.literal("device.location") }),
  Envelope.extend({ type: z.literal("haptics.impact"), payload: z.object({ style: z.enum(["light", "medium", "heavy", "soft", "rigid"]) }) }),
  Envelope.extend({ type: z.literal("haptics.notification"), payload: z.object({ type: z.enum(["success", "warning", "error"]) }) }),
  Envelope.extend({ type: z.literal("haptics.selection") }),
  Envelope.extend({ type: z.literal("console"), payload: z.object({ level: z.enum(["log", "info", "warn", "error"]), text: z.string().max(2000) }) }),
  Envelope.extend({
    type: z.literal("ui.dialog"),
    payload: z.object({
      kind: z.enum(["alert", "sheet"]).optional(),
      title: z.string().max(120).optional(),
      message: z.string().max(1000).optional(),
      buttons: z
        .array(z.object({ id: z.string().min(1).max(40), label: z.string().min(1).max(40), style: z.enum(["default", "cancel", "destructive"]).optional() }))
        .min(1)
        .max(6),
    }),
  }),
  Envelope.extend({
    type: z.literal("photos.pick"),
    payload: z.object({ source: z.enum(["library", "camera"]), multiple: z.boolean().optional(), maxDimension: z.number().int().min(256).max(4096).optional() }),
  }),
  Envelope.extend({
    type: z.literal("ui.share"),
    payload: z.object({ text: z.string().max(4000).optional(), url: z.url({ protocol: /^https?$/ }).max(2000).optional() }).refine((p) => p.text || p.url, "Share text or a URL"),
  }),
  Envelope.extend({ type: z.literal("ui.open"), payload: z.object({ url: z.url({ protocol: /^https?$/ }).max(2000) }) }),
  Envelope.extend({
    type: z.literal("people.pick"),
    payload: z.object({ title: z.string().max(80).optional(), multiple: z.boolean().optional(), include: z.enum(["members", "connections"]).optional() }),
  }),
  Envelope.extend({ type: z.literal("people.invite"), payload: SheetText.optional() }),
  Envelope.extend({ type: z.literal("people.connect"), payload: SheetText.extend({ id: z.string().min(1).max(64) }) }),
  Envelope.extend({ type: z.literal("people.open"), payload: SheetText.optional() }),
  Envelope.extend({ type: z.enum(["people.request", "people.accept", "people.decline", "people.disconnect"]), payload: z.object({ id: z.string().min(1).max(64) }) }),
  Envelope.extend({
    type: z.literal("people.report"),
    payload: z.object({ id: z.string().min(1).max(64), item: z.object({ collection: z.string().min(1).max(40), id: z.string().min(1).max(64) }).optional() }),
  }),
  Envelope.extend({ type: z.literal("people.changed") }),
  Envelope.extend({ type: z.literal("guest.enter"), payload: z.object({ answers: z.record(z.string().max(40), z.string().max(200)).refine((a) => Object.keys(a).length <= 10) }) }),
  Envelope.extend({ type: z.literal("guest.setName"), payload: z.object({ name: z.string().trim().min(1).max(40) }) }),
  Envelope.extend({ type: z.enum(["guest.leave", "guest.ended"]) }),
  Envelope.extend({ type: z.literal("spaces.open"), payload: z.object({ id: z.string().min(1).max(64) }) }),
]);
export type AppMessage = z.infer<typeof AppMessage>;
