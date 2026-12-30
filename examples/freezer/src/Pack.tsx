// A tub, a bag or a box, with its name on tape. Drawn at 116 by 128, standing on the bottom edge.
import { frosty, since, type Item } from "./items";

const INK = "#0f2a43";

export function Pack({ item, now, width = "100%" }: { item: Omit<Item, "count"> & { count?: number }; now: number; width?: number | string }) {
  const { kind, color, name } = item;
  const long = name.length > 8;
  return (
    <svg viewBox="0 0 116 128" style={{ width, display: "block", overflow: "visible" }} aria-hidden>
      {kind === "tub" && (
        <g>
          <path d="M10 40 H106 L99 122 Q98 128 92 128 H24 Q18 128 17 122 Z" fill={color} />
          <path d="M10 40 H106 L104.5 58 H11.5 Z" fill="#fff" opacity=".35" />
          <path d="M22 62 L26 118" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".45" />
          <rect x="4" y="27" width="108" height="16" rx="5" fill="#f4fafd" />
          <rect x="4" y="37" width="108" height="6" rx="3" fill="#b9d6e6" />
        </g>
      )}
      {kind === "bag" && (
        <g>
          <path d="M14 16 L20 10 L26 16 L32 10 L38 16 L44 10 L50 16 L56 10 L62 16 L68 10 L74 16 L80 10 L86 16 L92 10 L98 16 L102 12 Q98 34 107 66 Q114 104 104 122 Q101 128 94 128 H22 Q15 128 12 122 Q2 104 9 66 Q18 34 14 12 Z" fill={color} />
          <path d="M14 26 Q58 32 102 26" fill="none" stroke="#fff" strokeWidth="3" opacity=".5" />
          <path d="M20 44 Q12 78 20 112" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".4" />
          <path d="M98 50 Q106 84 97 116" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" opacity=".14" />
        </g>
      )}
      {kind === "box" && (
        <g>
          <path d="M6 30 L16 16 H112 L104 30 Z" fill={color} />
          <path d="M6 30 L16 16 H112 L104 30 Z" fill="#fff" opacity=".42" />
          <path d="M104 30 L112 16 V116 L104 128 Z" fill={color} />
          <path d="M104 30 L112 16 V116 L104 128 Z" fill={INK} opacity=".28" />
          <rect x="6" y="30" width="98" height="98" fill={color} />
          <rect x="6" y="108" width="98" height="8" fill="#fff" opacity=".4" />
        </g>
      )}
      <g transform={`rotate(${kind === "bag" ? -4 : kind === "tub" ? 2 : -1.5} 56 78)`}>
        <rect x="13" y="58" width="86" height="40" fill="#fffdf2" />
        <text x="56" y="77" textAnchor="middle" fontSize={long ? 14.5 : 18} fontWeight="800" fill={INK} {...(name.length > 11 && { textLength: 80, lengthAdjust: "spacingAndGlyphs" as const })}>{name}</text>
        <text x="56" y="91.5" textAnchor="middle" fontSize="11" fontWeight="600" fill={INK}>{since(item.at, now)}</text>
      </g>
      {frosty(item.at, now) && (
        <g fill="#fff">
          <path d="M8 128 V104 Q16 98 20 108 Q26 96 34 110 Q42 104 48 116 Q58 108 64 118 Q76 110 82 119 Q92 112 104 121 V128 Z" opacity=".88" />
          <circle cx="24" cy="50" r="4" opacity=".8" /><circle cx="34" cy="44" r="2.5" opacity=".8" /><circle cx="92" cy="52" r="3.5" opacity=".8" />
        </g>
      )}
      {(item.count ?? 1) > 1 && (
        <g>
          <circle cx="97" cy="34" r="17" fill={INK} stroke="#fff" strokeWidth="3" />
          <text x="97" y="40.5" textAnchor="middle" fontSize="18" fontWeight="800" fill="#fff">{item.count}</text>
        </g>
      )}
    </svg>
  );
}
