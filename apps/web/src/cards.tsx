// Apps shown as their library cards (ADR-029), the way Home and Apps show them: a grid that fits as many columns as the
// page allows and scales every card to fill its column, so cards stay big on a wide window. An app without a card gets
// a poster: its icon's mark, big, on a wash of its own colors, in the card's notched shape.
import { CARD_NOTCH, CARD_SIZES } from "@lineform/contracts";
import { CardFrame } from "@lineform/shell-kit/card";
import { Settings2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isAdmin, type App } from "./api";
import { AppIcon, designOf, DesignIcon } from "./icon";
import { Link } from "./router";
import { useWorkspace } from "./shell";

const GAP = 22;
const { width: CW, height: CH } = CARD_SIZES.wide;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Cards in columns at least `min` wide (at most `maxCols`); `rows` limits how many rows show. */
export function CardGrid({ apps, min = 240, maxCols = 6, rows, meta }: { apps: App[]; min?: number; maxCols?: number; rows?: number; meta: (app: App) => ReactNode }) {
  const [ref, width] = useWidth();
  const cols = Math.max(1, Math.min(maxCols, Math.floor((width + GAP) / (min + GAP))));
  const zoom = width ? (width - GAP * (cols - 1)) / cols / CW : 0;
  const shown = rows ? apps.slice(0, cols * rows) : apps;
  return (
    <div ref={ref} className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: `26px ${GAP}px` }}>
      {zoom > 0 && shown.map((a) => <AppCard key={a.id} app={a} zoom={zoom} meta={meta(a)} />)}
    </div>
  );
}

function AppCard({ app, zoom, meta }: { app: App; zoom: number; meta: ReactNode }) {
  const { cards, account } = useWorkspace();
  const card = cards[app.id];
  const to = app.liveDeploymentId || !isAdmin(app.role) ? `/apps/${app.id}` : `/apps/${app.id}/manage`;
  return (
    <div className="group relative min-w-0">
      <Link to={to} className="block rounded-[28px] transition focus-visible:ring-2 focus-visible:ring-brand" aria-label={app.name}>
        <div className="transition duration-200 group-hover:-translate-y-0.5" style={{ width: CW * zoom, height: CH * zoom }}>
          {/* The card's own page can't take clicks here: the whole card opens the app. */}
          <div className="pointer-events-none" style={{ zoom }}>
            {card ? <CardFrame html={card.html} data={card.data} size="wide" me={account.id} icon={<AppIcon app={app} size={CARD_NOTCH.wide - 7} />} /> : <Poster app={app} />}
          </div>
        </div>
        <p className="mt-2.5 truncate text-[14.5px] font-semibold">{app.name}</p>
        <p className="truncate text-[12.5px] text-muted">{meta}</p>
      </Link>
      {isAdmin(app.role) && (
        <Link
          to={`/apps/${app.id}/manage`}
          aria-label={`${app.name}: app page`}
          className="absolute top-2.5 left-2.5 grid size-8 place-items-center rounded-[10px] bg-tile/90 text-ink opacity-0 shadow-sm ring-1 ring-line backdrop-blur transition group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Settings2 className="size-4" />
        </Link>
      )}
    </div>
  );
}

export function Poster({ app }: { app: App }) {
  const n = CARD_NOTCH.wide;
  const design = designOf(app);
  const base = design.fill.kind === "gradient" ? design.fill.to : design.fill.color;
  const r = 28;
  const q = 11;
  const path = `M${r} 0 H${CW - r} A${r} ${r} 0 0 1 ${CW} ${r} V${CH - n - q} A${q} ${q} 0 0 1 ${CW - q} ${CH - n} H${CW - n + q} A${q} ${q} 0 0 0 ${CW - n} ${CH - n + q} V${CH - q} A${q} ${q} 0 0 1 ${CW - n - q} ${CH} H${r} A${r} ${r} 0 0 1 0 ${CH - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`;
  return (
    <div className="relative" style={{ width: CW, height: CH }}>
      <div
        className="grid place-items-center bg-tile"
        style={{ width: CW, height: CH, clipPath: `path('${path}')`, backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${base} 26%, transparent), color-mix(in srgb, ${base} 7%, transparent))` }}
      >
        <DesignIcon design={{ ...design, markColor: base, layout: "center", size: 0.62 }} size={CH * 0.5} markOnly />
      </div>
      <div className="absolute right-0 bottom-0">
        <AppIcon app={app} size={n - 7} />
      </div>
    </div>
  );
}
