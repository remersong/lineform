// iOS-style controls: segmented control, switch, stepper and tab bar. Inline styles (see index.ts); colors follow the
// text color and --lineform-accent, so they fit light and dark apps.
import { lineform } from "@lineform/sdk";
import { useEffect, type ReactNode } from "react";

const font = "system-ui, -apple-system, sans-serif";
const accent = "var(--lineform-accent, #007aff)";
const track = "color-mix(in srgb, currentColor 12%, transparent)";

/** A segmented control: one of a few options, with a sliding thumb. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  label?: string;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div role="radiogroup" aria-label={label} style={{ position: "relative", display: "grid", gridTemplateColumns: `repeat(${options.length}, 1fr)`, padding: 2, borderRadius: 9, background: track }}>
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: 2,
          bottom: 2,
          left: 2,
          width: `calc((100% - 4px) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
          transition: "transform 260ms cubic-bezier(0.25, 1, 0.3, 1)",
          borderRadius: 7,
          background: "var(--lineform-thumb, Canvas)",
          boxShadow: "0 1px 4px rgba(0,0,0,0.15)",
        }}
      />
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => {
            if (o.value === value) return;
            lineform.haptics.selection();
            onChange(o.value);
          }}
          style={{ position: "relative", padding: "7px 8px", border: 0, background: "none", color: "inherit", font: `${o.value === value ? 600 : 500} 14px/1.2 ${font}`, cursor: "pointer" }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** An iOS switch. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        lineform.haptics.impact("light");
        onChange(!checked);
      }}
      style={{
        position: "relative",
        width: 51,
        height: 31,
        flexShrink: 0,
        border: 0,
        borderRadius: 16,
        padding: 0,
        background: checked ? "var(--lineform-switch, #34c759)" : track,
        transition: "background-color 200ms",
        cursor: "pointer",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: 2,
          width: 27,
          height: 27,
          borderRadius: "50%",
          background: "#fff",
          boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
          transform: `translateX(${checked ? 20 : 0}px)`,
          transition: "transform 260ms cubic-bezier(0.25, 1.3, 0.4, 1)",
        }}
      />
    </button>
  );
}

/** − value + with limits; a tick on each step. */
export function Stepper({ value, onChange, min = -Infinity, max = Infinity, step = 1, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string }) {
  const change = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped === value) return;
    lineform.haptics.selection();
    onChange(clamped);
  };
  const half = (disabled: boolean, side: "left" | "right") => ({
    width: 47,
    height: 32,
    border: 0,
    background: "none",
    color: disabled ? "color-mix(in srgb, currentColor 30%, transparent)" : "inherit",
    font: `400 22px/1 ${font}`,
    cursor: disabled ? "default" : "pointer",
    borderLeft: side === "right" ? "0.5px solid color-mix(in srgb, currentColor 20%, transparent)" : undefined,
  });
  return (
    <div role="group" aria-label={label} style={{ display: "inline-flex", alignItems: "center", borderRadius: 9, background: track }}>
      <button aria-label="Decrease" disabled={value <= min} onClick={() => change(value - step)} style={half(value <= min, "left")}>
        −
      </button>
      <button aria-label="Increase" disabled={value >= max} onClick={() => change(value + step)} style={half(value >= max, "right")}>
        +
      </button>
    </div>
  );
}

export type Tab<T extends string> = { id: T; label: string; icon: ReactNode };

/** A bottom tab bar. Put it after your content; it sits on the bottom edge above the home indicator and handle. */
export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: Tab<T>[]; value: T; onChange: (id: T) => void }) {
  // While a tab bar is up, toasts and other bottom-pinned pieces sit above it (--lineform-tab-bar).
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--lineform-tab-bar", "56px");
    return () => {
      root.style.removeProperty("--lineform-tab-bar");
    };
  }, []);
  return (
    <nav
      role="tablist"
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        display: "grid",
        gridTemplateColumns: `repeat(${tabs.length}, 1fr)`,
        paddingBottom: "env(safe-area-inset-bottom)",
        background: "color-mix(in srgb, var(--lineform-screen, Canvas) 85%, transparent)",
        backdropFilter: "saturate(180%) blur(20px)",
        WebkitBackdropFilter: "saturate(180%) blur(20px)",
        borderTop: "0.5px solid color-mix(in srgb, currentColor 15%, transparent)",
      }}
    >
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => {
              if (!active) lineform.haptics.selection();
              onChange(t.id);
            }}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 2,
              padding: "7px 0 4px",
              border: 0,
              background: "none",
              color: active ? accent : "color-mix(in srgb, currentColor 50%, transparent)",
              font: `500 10px/1.2 ${font}`,
              cursor: "pointer",
            }}
          >
            <span style={{ display: "grid", placeItems: "center", height: 26 }}>{t.icon}</span>
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}

/** Space to leave at the bottom of content above a TabBar. */
export const TAB_BAR_SPACE = "calc(env(safe-area-inset-bottom) + 56px)";
