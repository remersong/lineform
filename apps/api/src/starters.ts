// The demo apps a new account starts with (ADR-050). They're ordinary apps the person owns: they can use, change, share and delete them.
// Only their files are special: every copy reads the same stored ones (storedAs in bundles.ts), so an account costs a few rows and no storage.
import { IconDesign } from "@lineform/contracts";
import type { Env } from "./env";
import { STARTERS } from "./generated/starters";
import board from "./starter-board.json";

const HOUR = 3_600_000, DAY = 24 * HOUR;
type Things = Record<string, [id: string, data: Record<string, unknown>][]>;

/** What's in each app at the start, made up. The first item of a collection counts as the newest one changed. */
const THINGS: Record<string, (accountId: string, now: number) => Things> = {
  "good-dog": (_, now) => ({
    dogs: [["dog", { name: "Biscuit" }]],
    log: ([["walk", 2], ["fed", 3], ["walk", 11], ["fed", 14], ["walk", 26], ["fed", 27]] as const).map(([kind, hours], i) => [`first-${i}`, { kind, at: new Date(now - hours * HOUR).toISOString() }]),
  }),
  "window-seat": (accountId, now) => ({
    flights: [
      [
        `now_${accountId}`,
        {
          code: "AA1",
          from: { code: "JFK", city: "New York", lat: 40.64, lon: -73.78 },
          to: { code: "LAX", city: "Los Angeles", lat: 33.94, lon: -118.41 },
          departs: `${new Date(now + 10 * DAY).toISOString().slice(0, 10)}T15:30`,
          offset: -5,
          side: "left",
          kind: "sunset",
        },
      ],
    ],
  }),
  pedalboard: () => ({ pedals: board.pedals.map(({ id, ...pedal }) => [id, pedal]), songs: board.songs.map(({ id, ...song }) => [id, song]) }),
  freezer: (_, now) => ({
    items: (
      [["Peas", "bag", 2, "#2f9e5b", 34], ["Chili", "tub", 3, "#e4572e", 18], ["Waffles", "box", 6, "#f2b632", 9], ["Dumplings", "bag", 4, "#e58aa9", 47], ["Stock", "tub", 2, "#9a6440", 124], ["Berries", "bag", 1, "#7a4fc0", 21], ["Pizza", "box", 1, "#e4572e", 3]] as const
    ).map(([name, kind, count, color, days]) => [name.toLowerCase(), { name, kind, count, color, at: new Date(now - days * DAY).toISOString() }]),
  }),
};

/** Gives a new account its demo apps, if this server has them (STARTERS). Never stops someone signing up. */
export async function addStarters(env: Pick<Env, "DB" | "STARTERS">, accountId: string, now = Date.now()) {
  if (env.STARTERS !== "1") return;
  const db = env.DB;
  const at = (ms: number) => new Date(ms).toISOString();
  try {
    await db.batch(
      STARTERS.flatMap((s, n) => {
        const id = crypto.randomUUID();
        const deployment = `${crypto.randomUUID()}-${s.key}`;
        const made = at(now - n * 1000); // in the order of the list, newest first
        const { icon = "sparkle", color = "#2563eb" } = s.manifest;
        const design = IconDesign.parse({ v: 3, mark: { kind: "glyph", name: icon }, fill: { kind: "solid", color } });
        return [
          // Kept off profiles: everyone has them, so they'd say nothing about anyone.
          db
            .prepare("insert into apps (id, slug, name, icon, color, icon_design, owner_type, owner_id, created_by, created_at, on_profiles) values (?, ?, ?, ?, ?, ?, 'account', ?, ?, ?, 0)")
            .bind(id, s.slug, s.manifest.name, icon, color, JSON.stringify(design), accountId, accountId, made),
          db.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'owner')").bind(id, accountId),
          db
            .prepare(
              `insert into deployments (id, app_id, number, status, message, manifest, files_json, created_by, created_via, created_at, ready_at, first_live_at, asks_server_reads)
               values (?, ?, 1, 'ready', 'A demo app to start with', ?, ?, ?, 'web', ?, ?, ?, 1)`,
            )
            .bind(deployment, id, JSON.stringify(s.manifest), JSON.stringify(s.files), accountId, made, made, made),
          db.prepare("update apps set live_deployment_id = ? where id = ?").bind(deployment, id),
          ...Object.entries(THINGS[s.slug]?.(accountId, now) ?? {}).flatMap(([collection, items]) =>
            items.map(([key, data], i) =>
              db
                .prepare("insert into documents (app_id, env, collection, id, owner_id, data, created_at, updated_at) values (?, 'prod', ?, ?, ?, ?, ?, ?)")
                .bind(id, collection, key, accountId, JSON.stringify(data), at(now - (items.length - i) * 1000 - 60_000), at(now - i * 1000)),
            ),
          ),
        ];
      }),
    );
  } catch (e) {
    console.error("starters", (e as Error).message);
  }
}
