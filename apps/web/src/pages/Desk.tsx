import { CARD_NOTCH, CARD_SIZES } from "@euclid/contracts";
import { CardFrame, localDate } from "@euclid/shell-kit/card";
import { Bug, FlaskConical, LayoutGrid, List, Minus, Plus, SquarePlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, isAdmin, type App } from "../api";
import { Notice, Spinner } from "../components";
import { AppIcon, designOf, DesignIcon } from "../icon";
import { Link, navigate } from "../router";
import { useDrafts, useWorkspace, Workspace } from "../shell";
import { lastOpened, sourceLabel } from "../versions";

// The Desk (one of the Library's views): your apps as their live cards (ADR-029) on a surface, where you put them, in
// groups you name. Drag a card to move it (it snaps to the dots), drag a group's label to move it with what's in it,
// drag its corner to resize, double-click its name to rename. The arrangement is kept in this browser.

export type Card = { html: string; data: unknown };
type Point = { x: number; y: number };
type Group = { id: string; name: string; x: number; y: number; w: number; h: number };
type Layout = { cards: Record<string, Point>; groups: Group[] };

const GRID = 22;
const CARD_W = 220;
const ZOOM_CARD = CARD_W / CARD_SIZES.wide.width;
const CARD_H = Math.round(CARD_SIZES.wide.height * ZOOM_CARD);
const TILE_H = CARD_H + 34; // the card and its name line
const CELL_W = CARD_W + GRID * 2;
const CELL_H = TILE_H + GRID * 2;
const PAD = GRID * 2;
const snap = (v: number) => Math.round(v / GRID) * GRID;
const inside = (p: Point, g: Group) => p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h;
const center = (p: Point): Point => ({ x: p.x + CARD_W / 2, y: p.y + TILE_H / 2 });

const storeKey = (accountId: string) => `euclid.desk.v1.${accountId}`;
function loadLayout(accountId: string): Layout | null {
  try {
    const raw = localStorage.getItem(storeKey(accountId));
    return raw ? (JSON.parse(raw) as Layout) : null;
  } catch {
    return null;
  }
}

/** A group sized for `n` cards in rows of three, at (x, y). */
function groupFor(id: string, name: string, x: number, y: number, n: number): Group {
  const cols = Math.max(1, Math.min(3, n));
  const rows = Math.max(1, Math.ceil(n / 3));
  return { id, name, x, y, w: cols * CELL_W + PAD - GRID * 2 + GRID * 2, h: rows * CELL_H + PAD };
}

/** Places apps that have no spot yet: into the first free cell of their default group, growing it if needed. */
function arrange(layout: Layout | null, owned: App[], shared: App[]): Layout {
  const next: Layout = layout ? { cards: { ...layout.cards }, groups: layout.groups.map((g) => ({ ...g })) } : { cards: {}, groups: [] };
  const place = (apps: App[], id: string, name: string) => {
    const fresh = apps.filter((a) => !next.cards[a.id]);
    if (!fresh.length) return;
    let g = next.groups.find((x) => x.id === id);
    if (!g) {
      const bottom = Math.max(GRID * 3, ...next.groups.map((x) => x.y + x.h + GRID * 3));
      g = groupFor(id, name, GRID * 3, bottom, fresh.length + apps.length - fresh.length);
      next.groups.push(g);
    }
    const taken = (p: Point) => Object.values(next.cards).some((c) => Math.abs(c.x - p.x) < CARD_W && Math.abs(c.y - p.y) < TILE_H);
    for (const app of fresh) {
      for (let i = 0; ; i++) {
        const p = { x: g.x + GRID * 2 + (i % 3) * CELL_W, y: g.y + GRID * 2 + Math.floor(i / 3) * CELL_H };
        if (taken(p)) continue;
        next.cards[app.id] = p;
        g.w = Math.max(g.w, p.x + CARD_W + GRID * 2 - g.x);
        g.h = Math.max(g.h, p.y + TILE_H + GRID * 2 - g.y);
        break;
      }
    }
  };
  place(owned, "yours", "Yours");
  place(shared, "shared", "Shared with you");
  return next;
}

/** Your apps arranged on a surface, where you put them (the Library's Desk view). */
export function DeskView({ apps, cards, me }: { apps: App[]; cards: Record<string, Card>; me: string }) {
  const [zoom, setZoom] = useState(1);
  const [layout, setLayout] = useState<Layout | null>(() => loadLayout(me));
  const [renaming, setRenaming] = useState<string | null>(null);
  const owned = useMemo(() => apps.filter((a) => a.role === "owner"), [apps]);
  const shared = useMemo(() => apps.filter((a) => a.role !== "owner"), [apps]);
  useEffect(() => setLayout((l) => arrange(l, owned, shared)), [owned, shared]);
  useEffect(() => {
    if (layout) localStorage.setItem(storeKey(me), JSON.stringify(layout));
  }, [layout, me]);
  if (!layout) return null;
  return (
    <>
      <DeskCanvas apps={apps} cards={cards} me={me} layout={layout} setLayout={setLayout} zoom={zoom} renaming={renaming} setRenaming={setRenaming} />
      <BottomBar
        zoom={zoom}
        setZoom={setZoom}
        onNewGroup={() => {
          const id = `g${Date.now().toString(36)}`;
          setLayout((l) => {
            if (!l) return l;
            const right = Math.max(GRID * 3, ...l.groups.map((g) => g.x + g.w + GRID * 3));
            return { ...l, groups: [...l.groups, { id, name: "New group", x: snap(right), y: GRID * 3, w: CELL_W + PAD, h: CELL_H + PAD }] };
          });
          setRenaming(id);
        }}
      />
    </>
  );
}

function DeskCanvas({
  apps,
  cards,
  me,
  layout,
  setLayout,
  zoom,
  renaming,
  setRenaming,
}: {
  apps: App[];
  cards: Record<string, Card>;
  me: string;
  layout: Layout;
  setLayout: (f: (l: Layout | null) => Layout | null) => void;
  zoom: number;
  renaming: string | null;
  setRenaming: (id: string | null) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ kind: "card" | "group" | "resize"; id: string; at: Point; offset: Point; moved: boolean; members?: string[] } | null>(null);
  const [live, setLive] = useState<Point | null>(null); // where the dragged thing is now (canvas coordinates)
  const byId = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);
  const width = Math.max(1600, ...layout.groups.map((g) => g.x + g.w + 400), ...Object.values(layout.cards).map((c) => c.x + 600));
  const height = Math.max(1100, ...layout.groups.map((g) => g.y + g.h + 300), ...Object.values(layout.cards).map((c) => c.y + 500));

  const toCanvas = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const r = scroller.current!.getBoundingClientRect();
      return { x: (e.clientX - r.left + scroller.current!.scrollLeft) / zoom, y: (e.clientY - r.top + scroller.current!.scrollTop) / zoom };
    },
    [zoom],
  );

  // Panning: drag the surface itself.
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const onSurfaceDown = (e: ReactPointerEvent) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.surface) return;
    pan.current = { x: e.clientX, y: e.clientY, left: scroller.current!.scrollLeft, top: scroller.current!.scrollTop };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const begin = (e: ReactPointerEvent, kind: "card" | "group" | "resize", id: string, origin: Point) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const p = toCanvas(e);
    const g = kind !== "card" ? layout.groups.find((x) => x.id === id) : undefined;
    const members = kind === "group" && g ? Object.entries(layout.cards).filter(([, c]) => inside(center(c), g)).map(([k]) => k) : undefined;
    setDrag({ kind, id, at: p, offset: kind === "resize" && g ? { x: g.x + g.w - p.x, y: g.y + g.h - p.y } : { x: origin.x - p.x, y: origin.y - p.y }, moved: false, members });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onMove = (e: ReactPointerEvent) => {
    if (pan.current) {
      scroller.current!.scrollLeft = pan.current.left - (e.clientX - pan.current.x);
      scroller.current!.scrollTop = pan.current.top - (e.clientY - pan.current.y);
      return;
    }
    if (!drag) return;
    const p = toCanvas(e);
    if (!drag.moved && Math.hypot(p.x - drag.at.x, p.y - drag.at.y) < 4 / zoom) return;
    if (!drag.moved) setDrag({ ...drag, moved: true });
    setLive({ x: p.x + drag.offset.x, y: p.y + drag.offset.y });
  };

  const onUp = () => {
    pan.current = null;
    if (!drag) return;
    const { kind, id, moved } = drag;
    if (!moved) {
      setDrag(null);
      if (kind === "card") navigate(`/apps/${id}`);
      return;
    }
    if (live) {
      setLayout((l) => {
        if (!l) return l;
        if (kind === "card") return { ...l, cards: { ...l.cards, [id]: { x: snap(Math.max(0, live.x)), y: snap(Math.max(0, live.y)) } } };
        const g = l.groups.find((x) => x.id === id)!;
        if (kind === "resize") {
          const groups = l.groups.map((x) => (x.id === id ? { ...x, w: snap(Math.max(CELL_W, live.x - x.x)), h: snap(Math.max(GRID * 6, live.y - x.y)) } : x));
          return { ...l, groups };
        }
        const dx = snap(Math.max(0, live.x)) - g.x;
        const dy = snap(Math.max(GRID, live.y)) - g.y;
        const cardsNext = { ...l.cards };
        for (const m of drag.members ?? []) cardsNext[m] = { x: cardsNext[m]!.x + dx, y: cardsNext[m]!.y + dy };
        return { cards: cardsNext, groups: l.groups.map((x) => (x.id === id ? { ...x, x: x.x + dx, y: x.y + dy } : x)) };
      });
    }
    setDrag(null);
    setLive(null);
  };

  // Where each thing is drawn right now (the dragged one follows the pointer; a moving group carries its cards).
  const groupPos = (g: Group): Group => {
    if (!drag?.moved || !live || drag.id !== g.id) return g;
    if (drag.kind === "resize") return { ...g, w: Math.max(CELL_W, live.x - g.x), h: Math.max(GRID * 6, live.y - g.y) };
    return { ...g, x: live.x, y: live.y };
  };
  const cardPos = (id: string, p: Point): Point => {
    if (drag?.moved && live) {
      if (drag.kind === "card" && drag.id === id) return live;
      if (drag.kind === "group" && drag.members?.includes(id)) {
        const g = layout.groups.find((x) => x.id === drag.id)!;
        return { x: p.x + live.x - g.x, y: p.y + live.y - g.y };
      }
    }
    return p;
  };
  const target = drag?.kind === "card" && drag.moved && live ? layout.groups.find((g) => inside(center(live), g))?.id : undefined;

  return (
    <div
      ref={scroller}
      className="absolute inset-0 overflow-auto bg-surface"
      style={{ backgroundImage: "radial-gradient(var(--dots) 1.1px, transparent 1.3px)", backgroundSize: `${GRID * zoom}px ${GRID * zoom}px`, cursor: pan.current ? "grabbing" : undefined }}
      onPointerDown={onSurfaceDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <div data-surface="1" style={{ width: width * zoom, height: height * zoom, position: "relative" }}>
        <div data-surface="1" style={{ zoom, position: "absolute", inset: 0, width, height }}>
          {layout.groups.map((g0) => {
            const g = groupPos(g0);
            const empty = !Object.values(layout.cards).some((c) => inside(center(c), g0));
            return (
              <div key={g.id} className="absolute" style={{ left: g.x, top: g.y, width: g.w, height: g.h }}>
                <div className={`absolute inset-0 rounded-[30px] border-[1.5px] transition-colors ${target === g.id ? "border-brand bg-brand/[0.04]" : "border-line"}`} data-surface="1" />
                <div className="absolute -top-3.5 left-5 flex items-center gap-1 bg-surface px-2">
                  {renaming === g.id ? (
                    <input
                      autoFocus
                      defaultValue={g.name}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={(e) => {
                        const name = e.currentTarget.value.trim() || g.name;
                        setLayout((l) => l && { ...l, groups: l.groups.map((x) => (x.id === g.id ? { ...x, name } : x)) });
                        setRenaming(null);
                      }}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
                      className="w-40 rounded-md bg-tile px-1.5 py-0.5 text-[13px] font-bold outline-none ring-2 ring-brand"
                    />
                  ) : (
                    <span
                      onPointerDown={(e) => begin(e, "group", g.id, { x: g.x, y: g.y })}
                      onDoubleClick={() => setRenaming(g.id)}
                      title="Drag to move the group. Double-click to rename."
                      className="cursor-grab text-[13px] font-bold select-none active:cursor-grabbing"
                    >
                      {g.name}
                    </span>
                  )}
                  {empty && renaming !== g.id && (
                    <button aria-label={`Remove ${g.name}`} onClick={() => setLayout((l) => l && { ...l, groups: l.groups.filter((x) => x.id !== g.id) })} className="rounded p-0.5 text-muted hover:text-ink">
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
                <div
                  onPointerDown={(e) => begin(e, "resize", g.id, { x: g.x, y: g.y })}
                  title="Drag to resize"
                  className="absolute -right-1 -bottom-1 size-5 cursor-nwse-resize"
                  style={{ background: "linear-gradient(135deg, transparent 55%, var(--line) 55%, var(--line) 65%, transparent 65%, transparent 75%, var(--line) 75%, var(--line) 85%, transparent 85%)" }}
                />
              </div>
            );
          })}
          {Object.entries(layout.cards).map(([id, p0]) => {
            const app = byId.get(id);
            if (!app) return null;
            const p = cardPos(id, p0);
            const lifted = drag?.moved && drag.kind === "card" && drag.id === id;
            return (
              <div
                key={id}
                className={`absolute ${lifted ? "z-20" : "z-10"}`}
                style={{ left: p.x, top: p.y, width: CARD_W, transition: lifted || (drag?.kind === "group" && drag.moved) ? "none" : "left 180ms ease, top 180ms ease" }}
              >
                <DeskTile app={app} card={cards[id]} me={me} lifted={!!lifted} onPointerDown={(e) => begin(e, "card", id, p0)} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** An app on the desk: its card (or its mark on a wash), the icon in the notch, its name and how it's doing. */
function DeskTile({ app, card, me, lifted, onPointerDown }: { app: App; card?: Card; me: string; lifted: boolean; onPointerDown: (e: ReactPointerEvent) => void }) {
  const { errors } = useWorkspace();
  const admin = isAdmin(app.role);
  const notch = CARD_NOTCH.wide;
  const errs = errors[app.id]?.length ?? 0;
  const status = !app.liveDeploymentId
    ? { text: "Not live yet", tone: "text-muted" }
    : admin && app.pendingDeployment
      ? { text: `Version ${app.pendingDeployment.number} to try`, tone: "font-semibold text-brand" }
      : errs
        ? { text: `${errs} error${errs > 1 ? "s" : ""}`, tone: "font-semibold text-red-600" }
        : { text: app.role === "owner" ? `Version ${app.liveDeploymentNumber}` : "Shared", tone: "text-muted" };
  return (
    <div className={app.liveDeploymentId ? "" : "opacity-60"}>
      <div
        onPointerDown={onPointerDown}
        role="link"
        tabIndex={0}
        aria-label={app.name}
        onKeyDown={(e) => e.key === "Enter" && navigate(`/apps/${app.id}`)}
        className="relative cursor-pointer touch-none transition-[transform,filter] duration-150 select-none"
        style={{
          height: CARD_H,
          transform: lifted ? "scale(1.04) rotate(-1deg)" : undefined,
          filter: lifted ? "drop-shadow(0 18px 26px rgba(20,20,22,0.22))" : "drop-shadow(0 4px 10px rgba(20,20,22,0.07))",
        }}
      >
        <div style={{ zoom: ZOOM_CARD, pointerEvents: "none" }}>
          {card ? <CardFrame html={card.html} data={card.data} size="wide" me={me} icon={<span />} /> : <Poster app={app} />}
        </div>
        <button
          type="button"
          aria-label={admin ? `${app.name} settings` : app.name}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => navigate(admin ? `/apps/${app.id}/manage` : `/apps/${app.id}`)}
          className="absolute right-0 bottom-0 transition hover:scale-105 active:scale-95"
        >
          <AppIcon app={app} size={Math.round((notch - 7) * ZOOM_CARD)} />
        </button>
      </div>
      <div className="mt-2 flex items-baseline gap-2 px-0.5">
        <span className="truncate text-[14px] font-bold">{app.name}</span>
        <span className={`shrink-0 text-[12px] ${status.tone}`}>{status.text}</span>
      </div>
    </div>
  );
}

/** For apps without a card: the icon's mark, big, on a wash of its own colors, in the card's notched shape. */
function Poster({ app }: { app: App }) {
  const { width, height } = CARD_SIZES.wide;
  const n = CARD_NOTCH.wide;
  const design = designOf(app);
  const base = design.fill.kind === "gradient" ? design.fill.to : design.fill.color;
  const r = 28;
  const q = 11;
  const path = `M${r} 0 H${width - r} A${r} ${r} 0 0 1 ${width} ${r} V${height - n - q} A${q} ${q} 0 0 1 ${width - q} ${height - n} H${width - n + q} A${q} ${q} 0 0 0 ${width - n} ${height - n + q} V${height - q} A${q} ${q} 0 0 1 ${width - n - q} ${height} H${r} A${r} ${r} 0 0 1 0 ${height - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`;
  return (
    <div
      className="grid place-items-center bg-tile"
      style={{ width, height, clipPath: `path('${path}')`, backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${base} 26%, transparent), color-mix(in srgb, ${base} 7%, transparent))` }}
    >
      <DesignIcon design={{ ...design, markColor: base, layout: "center", size: 0.62 }} size={height * 0.5} markOnly />
    </div>
  );
}

/** Zoom and a new group: a small bar floating at the bottom of the desk. */
function BottomBar({ zoom, setZoom, onNewGroup }: { zoom: number; setZoom: (z: number) => void; onNewGroup: () => void }) {
  return (
    <div className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-menu p-1.5 shadow-[0_14px_34px_-16px_rgba(0,0,0,0.35)] ring-1 ring-line">
      <button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.5, +(zoom - 0.1).toFixed(2)))} className="grid size-9 place-items-center rounded-[11px] hover:bg-surface">
        <Minus className="size-4" />
      </button>
      <button onClick={() => setZoom(1)} className="w-12 text-[13px] font-semibold text-muted tabular-nums hover:text-ink">
        {Math.round(zoom * 100)}%
      </button>
      <button aria-label="Zoom in" onClick={() => setZoom(Math.min(1.5, +(zoom + 0.1).toFixed(2)))} className="grid size-9 place-items-center rounded-[11px] hover:bg-surface">
        <Plus className="size-4" />
      </button>
      <span className="mx-1.5 h-6 w-px bg-line" />
      <button onClick={onNewGroup} className="flex h-9 items-center gap-2 rounded-[11px] px-3 text-[13.5px] font-semibold hover:bg-surface">
        <SquarePlus className="size-4" /> Group
      </button>
    </div>
  );
}
